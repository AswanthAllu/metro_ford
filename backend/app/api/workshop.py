"""PostgreSQL-backed Workshop, Inspection, Parts Reservation, and Scheduling API."""

from datetime import UTC, datetime, time, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.agents.service_manager_agent import ServiceManagerAgent
from app.config import Settings, get_settings
from app.core.permissions import AuthenticatedActor, require_permission
from app.db.models import (
    Booking,
    BookingAllocation,
    Inspection,
    InventoryStock,
    Part,
    PartsReservation,
    RepairProposal,
    ServiceChecklist,
    ServiceOrder,
    ServiceTask,
    ServiceType,
    StockMovement,
    User,
    Vehicle,
    VehicleModel,
)
from app.db.session import get_session
from app.repositories.booking import BookingRepository
from app.services.inspection_service import build_ai_repair_recommendation
from app.services.scheduling_service import generate_scheduling_suggestions

router = APIRouter(prefix="/api/workshop", tags=["workshop"])


def _now_naive() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def _serialize_service_order(so: ServiceOrder) -> dict[str, Any]:
    return {
        "id": str(so.id),
        "booking_id": str(so.booking_id),
        "odometer": so.odometer,
        "concern": so.concern or "",
        "initial_notes": so.initial_notes or "",
        "service_type": so.service_type,
        "status": so.status,
        "repair_plan_status": so.repair_plan_status,
        "work_summary": so.work_summary,
        "checked_in_at": so.check_in_at.isoformat(),
        "completed_at": so.completed_at.isoformat() if so.completed_at else None,
    }


def _serialize_task(t: ServiceTask) -> dict[str, Any]:
    return {
        "id": str(t.id),
        "task_code": t.display_code,
        "service_order_id": str(t.service_order_id),
        "technician_user_id": str(t.assigned_user_id) if t.assigned_user_id else None,
        "title": t.description,
        "task_type": t.task_type,
        "required_skill": t.required_skill or "general_service",
        "status": t.status,
        "work_notes": t.completion_notes or "",
        "rejection_reason": t.rejection_reason,
        "assigned_at": t.assigned_at.isoformat() if t.assigned_at else None,
        "started_at": t.started_at.isoformat() if t.started_at else None,
        "completed_at": t.completed_at.isoformat() if t.completed_at else None,
    }


@router.post("/services/check-in", status_code=status.HTTP_201_CREATED)
def check_in_service_order(
    payload: dict[str, Any] = Body(...),
    _actor: AuthenticatedActor = Depends(require_permission("booking.update")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    raw_booking_id = str(payload.get("booking_id") or "").strip()
    if not raw_booking_id:
        raise HTTPException(status_code=400, detail="booking_id is required.")
    try:
        booking_uuid = UUID(raw_booking_id)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Invalid booking_id UUID.") from exc

    booking = session.get(Booking, booking_uuid)
    if booking is None:
        raise HTTPException(status_code=404, detail="Booking not found.")

    existing = session.scalar(
        select(ServiceOrder).where(ServiceOrder.booking_id == booking_uuid)
    )
    if existing is not None:
        raise HTTPException(
            status_code=409,
            detail="Service order already exists for this booking.",
        )

    st = session.get(ServiceType, booking.service_type_id)
    inferred_type = "GENERAL" if (st is None or st.category == "SERVICE") else "REPAIR"
    service_type = str(payload.get("service_type") or inferred_type).upper()
    if service_type not in ("GENERAL", "REPAIR"):
        service_type = inferred_type

    now = _now_naive()
    so = ServiceOrder(
        booking_id=booking_uuid,
        odometer=int(payload.get("odometer") or 0),
        concern=str(payload.get("concern") or booking.customer_concern or ""),
        initial_notes=str(payload.get("initial_notes") or ""),
        service_type=service_type,
        status="CHECKED_IN",
        repair_plan_status="NOT_REQUIRED" if service_type == "GENERAL" else "PENDING_INSPECTION",
        check_in_at=now,
    )
    booking.status = "CHECKED_IN"
    session.add(so)
    session.flush()

    if service_type == "GENERAL":
        default_items = [
            ("oil_change", "Engine Oil Change"),
            ("filter_replacement", "Filter Replacement"),
            ("ac_inspection", "AC Inspection"),
            ("general_inspection", "General Inspection"),
        ]
        for key, label in default_items:
            session.add(
                ServiceChecklist(
                    service_order_id=so.id,
                    item_key=key,
                    label=label,
                    is_required=True,
                    status="PENDING",
                )
            )

    session.commit()
    session.refresh(so)
    return {"data": _serialize_service_order(so)}


@router.get("/services/{sr_id}/checklist")
def get_checklist(
    sr_id: UUID,
    _actor: AuthenticatedActor = Depends(require_permission("workshop.view")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    items = session.scalars(
        select(ServiceChecklist).where(ServiceChecklist.service_order_id == sr_id)
    ).all()
    return {
        "data": [
            {
                "id": str(i.id),
                "item_key": i.item_key,
                "label": i.label,
                "is_required": i.is_required,
                "status": i.status,
                "na_reason": i.na_reason,
            }
            for i in items
        ]
    }


@router.patch("/services/{sr_id}/checklist/{item_id}")
def update_checklist(
    sr_id: UUID,
    item_id: UUID,
    payload: dict[str, Any] = Body(...),
    _actor: AuthenticatedActor = Depends(require_permission("workshop.execute")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    item = session.scalar(
        select(ServiceChecklist).where(
            ServiceChecklist.id == item_id,
            ServiceChecklist.service_order_id == sr_id,
        )
    )
    if item is None:
        raise HTTPException(status_code=404, detail="Checklist item not found.")

    next_status = str(payload.get("status") or "")
    if next_status not in ("PENDING", "COMPLETED", "NOT_APPLICABLE"):
        raise HTTPException(status_code=400, detail="Invalid checklist status.")
    na_reason = str(payload.get("na_reason") or "").strip()
    if next_status == "NOT_APPLICABLE" and not na_reason:
        raise HTTPException(
            status_code=400,
            detail="na_reason is required when marking NOT_APPLICABLE.",
        )
    item.status = next_status
    item.na_reason = na_reason if next_status == "NOT_APPLICABLE" else None
    session.commit()
    session.refresh(item)
    return {
        "data": {
            "id": str(item.id),
            "item_key": item.item_key,
            "label": item.label,
            "is_required": item.is_required,
            "status": item.status,
            "na_reason": item.na_reason,
        }
    }


@router.post("/services/{sr_id}/inspections", status_code=status.HTTP_201_CREATED)
def record_inspection(
    sr_id: UUID,
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(require_permission("workshop.inspect")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    so = session.get(ServiceOrder, sr_id)
    if so is None:
        raise HTTPException(status_code=404, detail="Service order not found.")

    tech_id = actor.id
    if payload.get("technician_user_id"):
        try:
            tech_id = UUID(str(payload["technician_user_id"]))
        except ValueError:
            pass

    now = _now_naive()
    insp = Inspection(
        service_order_id=sr_id,
        technician_user_id=tech_id,
        odometer_reading=int(payload.get("odometer") or so.odometer),
        findings=str(payload.get("physicalFindings") or payload.get("issueDescription") or ""),
        observations=str(payload.get("diagnosticObservations") or ""),
        inspection_status="RECORDED",
        repair_category_id=str(payload.get("repairCategoryId") or "engine_mechanical"),
        estimated_days=max(1, int(payload.get("estimatedDays") or 1)),
        recommended_part_ids=list(payload.get("recommendedPartIds") or []),
        recorded_at=now,
    )
    so.repair_plan_status = "PENDING_APPROVAL"
    session.add(insp)
    session.commit()
    session.refresh(insp)
    return {
        "data": {
            "id": str(insp.id),
            "service_order_id": str(insp.service_order_id),
            "technician_user_id": str(insp.technician_user_id),
            "physical_findings": insp.findings or "",
            "diagnostic_observations": insp.observations or "",
            "repair_category_id": insp.repair_category_id,
            "estimated_days": insp.estimated_days or 1,
            "recommended_part_ids": list(insp.recommended_part_ids or []),
            "recorded_at": (insp.recorded_at or now).isoformat(),
        }
    }


@router.post("/services/{sr_id}/ai-repair-analysis")
def run_ai_repair_analysis(
    sr_id: UUID,
    _actor: AuthenticatedActor = Depends(require_permission("workshop.inspect")),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    so = session.get(ServiceOrder, sr_id)
    if so is None:
        raise HTTPException(status_code=404, detail="Service order not found.")

    vehicle_label = "Ford Vehicle"
    booking = session.get(Booking, so.booking_id)
    if booking is not None:
        vehicle = session.get(Vehicle, booking.vehicle_id)
        if vehicle is not None:
            vm = session.get(VehicleModel, vehicle.vehicle_model_id)
            model_name = vm.model_name if vm is not None else "Ford"
            year = vehicle.manufacturing_year or 2024
            vehicle_label = f"{year} {model_name} ({vehicle.registration_number})"

    plan = ServiceManagerAgent(session, settings).analyze_inspection(
        service_order_id=str(sr_id),
        vehicle_label=vehicle_label,
    )
    if plan is None:
        raise HTTPException(
            status_code=400,
            detail="Record an inspection before running AI analysis.",
        )
    return {"data": plan}


@router.post("/services/{sr_id}/repair-plan/revise", status_code=status.HTTP_201_CREATED)
def revise_repair_plan(
    sr_id: UUID,
    payload: dict[str, Any] = Body(...),
    _actor: AuthenticatedActor = Depends(require_permission("workshop.inspect")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    so = session.get(ServiceOrder, sr_id)
    if so is None:
        raise HTTPException(status_code=404, detail="Service order not found.")

    max_rev = session.scalar(
        select(func.max(RepairProposal.revision_no)).where(
            RepairProposal.service_order_id == sr_id
        )
    )
    next_rev = int(max_rev or 0) + 1
    items = list(payload.get("items") or [])
    est_total = sum(Decimal(str(i.get("estimated_cost") or 0)) for i in items)
    prop = RepairProposal(
        service_order_id=sr_id,
        revision_no=next_rev,
        items=items,
        estimated_total=est_total,
        manager_status="PENDING",
        customer_status="PENDING",
        estimated_days=max(1, int(payload.get("estimated_days") or 1)),
        notes=str(payload.get("notes") or ""),
    )
    so.repair_plan_status = "PENDING_APPROVAL"
    session.add(prop)
    session.commit()
    session.refresh(prop)
    return {
        "data": {
            "id": str(prop.id),
            "service_order_id": str(prop.service_order_id),
            "revision_no": prop.revision_no,
            "items": prop.items,
            "estimated_total": float(prop.estimated_total),
            "estimated_days": prop.estimated_days or 1,
            "manager_status": prop.manager_status,
            "customer_status": prop.customer_status,
        }
    }


@router.post("/services/{sr_id}/repair-plan/review")
def review_repair_plan(
    sr_id: UUID,
    payload: dict[str, Any] = Body(...),
    _actor: AuthenticatedActor = Depends(require_permission("workshop.approve_repair_plan")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    so = session.get(ServiceOrder, sr_id)
    if so is None:
        raise HTTPException(status_code=404, detail="Service order not found.")

    decision = "REJECTED" if payload.get("decision") == "REJECT" else "APPROVED"
    so.repair_plan_status = decision
    latest_prop = session.scalar(
        select(RepairProposal)
        .where(RepairProposal.service_order_id == sr_id)
        .order_by(RepairProposal.revision_no.desc())
    )
    if latest_prop is not None:
        latest_prop.manager_status = decision
        if payload.get("customer_approved"):
            latest_prop.customer_status = "APPROVED"

    if decision == "APPROVED":
        booking = session.get(Booking, so.booking_id)
        requested_days = payload.get("duration_days")
        if booking is not None and (so.service_type == "GENERAL" or requested_days is not None):
            duration_days = max(1, int(requested_days or booking.duration_days or 1))
            start_date = booking.booking_date.date()
            repo = BookingRepository(session)
            repair_limit = get_settings().repair_daily_capacity
            new_days = [start_date + timedelta(days=i) for i in range(duration_days)]
            for day in new_days:
                repo.acquire_capacity_lock(day)
                used = repo.count_active_by_date_and_categories(
                    day, ("REPAIR", "BOTH"), exclude_booking_id=booking.id
                )
                if used >= repair_limit:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail=f"Repair daily capacity is full for {day.isoformat()}.",
                    )

            so.service_type = "REPAIR"
            booking.duration_days = duration_days
            repair_type = session.scalar(
                select(ServiceType).where(ServiceType.category == "REPAIR")
            )
            if repair_type is not None:
                booking.service_type_id = repair_type.id

            existing_allocs = session.scalars(
                select(BookingAllocation).where(BookingAllocation.booking_id == booking.id)
            ).all()
            for row in existing_allocs:
                session.delete(row)
            session.flush()
            for day in new_days:
                session.add(
                    BookingAllocation(
                        booking_id=booking.id,
                        allocation_date=day,
                        service_category="REPAIR",
                    )
                )

    session.commit()
    return {
        "data": {
            "service_order_id": str(sr_id),
            "repair_plan_status": decision,
            "service_type": so.service_type,
        }
    }


@router.post("/services/{sr_id}/assign", status_code=status.HTTP_201_CREATED)
def assign_task(
    sr_id: UUID,
    payload: dict[str, Any] = Body(...),
    _actor: AuthenticatedActor = Depends(require_permission("workshop.assign")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    so = session.get(ServiceOrder, sr_id)
    if so is None:
        raise HTTPException(status_code=404, detail="Service order not found.")

    tech_uuid = UUID(str(payload["technician_user_id"]))
    tech = session.get(User, tech_uuid)
    if tech is None or not tech.is_active:
        raise HTTPException(status_code=404, detail="Active technician not found.")

    required_skill = str(payload.get("required_skill") or "general_service").strip()
    tech_skills = [str(s) for s in (tech.skills or [])]
    if tech_skills and required_skill not in tech_skills:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Technician {tech.name} does not hold required skill '{required_skill}'.",
        )

    ist_tz = ZoneInfo("Asia/Kolkata")
    ist_today = datetime.now(ist_tz).date()
    ist_start = datetime.combine(ist_today, time.min, tzinfo=ist_tz)
    ist_end = ist_start + timedelta(days=1)
    utc_start = ist_start.astimezone(UTC).replace(tzinfo=None)
    utc_end = ist_end.astimezone(UTC).replace(tzinfo=None)

    other_tech_on_vehicle = session.scalar(
        select(ServiceTask).where(
            ServiceTask.service_order_id == sr_id,
            ServiceTask.assigned_user_id.is_not(None),
            ServiceTask.assigned_user_id != tech_uuid,
            (ServiceTask.status != "COMPLETED")
            | (
                (ServiceTask.status == "COMPLETED")
                & (ServiceTask.completed_at >= utc_start)
                & (ServiceTask.completed_at < utc_end)
            ),
        )
    )
    if other_tech_on_vehicle is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only one technician may work on a vehicle per working day.",
        )

    tech_on_other_vehicle = session.scalar(
        select(ServiceTask).where(
            ServiceTask.assigned_user_id == tech_uuid,
            ServiceTask.service_order_id != sr_id,
            (ServiceTask.status != "COMPLETED")
            | (
                (ServiceTask.status == "COMPLETED")
                & (ServiceTask.completed_at >= utc_start)
                & (ServiceTask.completed_at < utc_end)
            ),
        )
    )
    if tech_on_other_vehicle is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Technician {tech.name} is already assigned to another vehicle today.",
        )

    title = str(payload.get("title") or "Service Task").strip()
    dup = session.scalar(
        select(ServiceTask).where(
            ServiceTask.service_order_id == sr_id,
            ServiceTask.assigned_user_id == tech_uuid,
            ServiceTask.description == title,
            ServiceTask.status != "COMPLETED",
        )
    )
    if dup is not None:
        raise HTTPException(
            status_code=409,
            detail="Duplicate active task assignment for this technician and service order.",
        )

    now = _now_naive()
    task = ServiceTask(
        service_order_id=sr_id,
        description=title,
        task_type=so.service_type,
        required_skill=required_skill,
        assigned_user_id=tech_uuid,
        status="ASSIGNED",
        assigned_at=now,
    )
    so.status = "IN_PROGRESS"
    booking = session.get(Booking, so.booking_id)
    if booking is not None:
        booking.status = "IN_PROGRESS"

    session.add(task)
    session.commit()
    session.refresh(task)
    return {"data": _serialize_task(task)}


@router.patch("/tasks/{task_id}/status")
def update_task_status(
    task_id: UUID,
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(require_permission("workshop.execute")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    task = session.get(ServiceTask, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found.")

    can_override = (
        "workshop.assign" in actor.permissions
        or "workshop.complete" in actor.permissions
    )
    if not can_override and task.assigned_user_id != actor.id:
        raise HTTPException(
            status_code=403,
            detail="Technicians can only update their own assigned tasks.",
        )

    next_status = str(payload.get("status") or task.status)
    if (
        next_status == "COMPLETED"
        and task.assigned_user_id == actor.id
        and "workshop.complete" not in actor.permissions
    ):
        raise HTTPException(
            status_code=403,
            detail="Technicians cannot approve their own tasks; submit for manager review.",
        )

    if next_status == "PENDING_APPROVAL":
        checklist = session.scalars(
            select(ServiceChecklist).where(
                ServiceChecklist.service_order_id == task.service_order_id
            )
        ).all()
        incomplete = [
            c.label
            for c in checklist
            if c.is_required
            and (
                c.status == "PENDING"
                or (c.status == "NOT_APPLICABLE" and not (c.na_reason or "").strip())
            )
        ]
        if incomplete:
            raise HTTPException(
                status_code=400,
                detail=f"Required checklist items must be completed: {', '.join(incomplete)}",
            )

    now = _now_naive()
    task.status = next_status
    if payload.get("work_notes") is not None:
        task.completion_notes = str(payload["work_notes"])
    if task.started_at is None:
        task.started_at = now
    if next_status == "COMPLETED":
        task.completed_at = now
        task.manager_approved_at = now

    session.commit()
    session.refresh(task)
    return {"data": _serialize_task(task)}


@router.post("/tasks/{task_id}/review")
def review_task(
    task_id: UUID,
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(require_permission("workshop.complete")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    task = session.get(ServiceTask, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found.")
    if task.assigned_user_id == actor.id:
        raise HTTPException(
            status_code=403,
            detail="Technicians cannot approve or reject their own tasks.",
        )

    decision = str(payload.get("decision") or "APPROVE").upper()
    reason = str(payload.get("reason") or "").strip()
    if decision == "REJECT":
        if not reason:
            raise HTTPException(
                status_code=400,
                detail="A rejection reason is required when returning a task for rework.",
            )
        task.status = "REWORK_REQUIRED"
        task.rejection_reason = reason
    else:
        now = _now_naive()
        task.status = "COMPLETED"
        task.rejection_reason = None
        task.completed_at = now
        task.manager_approved_at = now

    session.commit()
    session.refresh(task)
    return {"data": _serialize_task(task)}


@router.post("/tasks/{task_id}/parts-consume")
def consume_parts(
    task_id: UUID,
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(require_permission("workshop.execute")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    task = session.get(ServiceTask, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found.")
    if actor.role == "TECHNICIAN" and task.assigned_user_id != actor.id:
        raise HTTPException(
            status_code=403,
            detail="Technicians can only log parts for their own assigned tasks.",
        )

    part_id = UUID(str(payload["part_id"]))
    quantity = int(payload.get("quantity") or 1)
    if quantity <= 0:
        raise HTTPException(status_code=400, detail="Quantity must be positive.")

    action_type = str(payload.get("action_type") or "REPLACED").upper()
    idem_key = payload.get("idempotency_key")
    if idem_key:
        existing_mov = session.scalar(
            select(StockMovement).where(StockMovement.idempotency_key == str(idem_key))
        )
        if existing_mov is not None:
            stock = session.scalar(
                select(InventoryStock).where(InventoryStock.part_id == part_id)
            )
            return {
                "data": {
                    "deduplicated": True,
                    "on_hand_qty": stock.on_hand_qty if stock else 0,
                    "movement": None,
                }
            }

    stock = session.scalar(
        select(InventoryStock)
        .where(InventoryStock.part_id == part_id)
        .with_for_update()
    )
    if stock is None:
        raise HTTPException(status_code=404, detail="Part stock not found.")

    movement_data = None
    if action_type == "REPLACED":
        if stock.on_hand_qty < quantity:
            raise HTTPException(
                status_code=409,
                detail="Insufficient physical stock for parts consumption.",
            )
        release_qty = min(quantity, stock.reserved_qty)
        stock.on_hand_qty -= quantity
        stock.reserved_qty -= release_qty
        mov = StockMovement(
            part_id=part_id,
            service_order_id=task.service_order_id,
            task_id=task.id,
            transaction_type="SERVICE_DEDUCTION",
            quantity=-quantity,
            action_type="REPLACED",
            reason=f"Consumed on {task.display_code}",
            actor_user_id=actor.id if actor.account_type == "STAFF" else None,
            idempotency_key=str(idem_key) if idem_key else None,
            created_at=_now_naive(),
        )
        session.add(mov)
        session.flush()
        movement_data = {
            "id": str(mov.id),
            "part_id": str(mov.part_id),
            "quantity": mov.quantity,
            "transaction_type": mov.transaction_type,
        }

    session.commit()
    return {
        "data": {
            "deduplicated": False,
            "on_hand_qty": stock.on_hand_qty,
            "movement": movement_data,
        }
    }


@router.post("/parts/reserve", status_code=status.HTTP_201_CREATED)
def reserve_part(
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(require_permission("workshop.view")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    part_id = UUID(str(payload["part_id"]))
    sr_id = UUID(str(payload["service_order_id"]))
    quantity = int(payload.get("quantity") or 1)
    if quantity <= 0:
        raise HTTPException(status_code=400, detail="Reservation quantity must be positive.")

    part = session.get(Part, part_id)
    so = session.get(ServiceOrder, sr_id)
    if part is None or so is None:
        raise HTTPException(status_code=404, detail="Part or service order not found.")

    booking = session.get(Booking, so.booking_id)
    vehicle = session.get(Vehicle, booking.vehicle_id) if booking else None
    model = session.get(VehicleModel, vehicle.vehicle_model_id) if vehicle else None
    model_code = model.code if model and model.code else None

    compat = list(part.compatible_models or [])
    if compat and model_code and model_code not in compat:
        raise HTTPException(
            status_code=400,
            detail="Part is not compatible with the vehicle model.",
        )

    stock = session.scalar(
        select(InventoryStock)
        .where(InventoryStock.part_id == part_id)
        .with_for_update()
    )
    if stock is None or (stock.on_hand_qty - stock.reserved_qty) < quantity:
        raise HTTPException(status_code=409, detail="Insufficient available stock.")

    stock.reserved_qty += quantity
    res = PartsReservation(
        part_id=part_id,
        service_order_id=sr_id,
        task_id=UUID(str(payload["task_id"])) if payload.get("task_id") else None,
        quantity=quantity,
        status="RESERVED",
        reserved_by_user_id=actor.id if actor.account_type == "STAFF" else None,
        created_at=_now_naive(),
    )
    session.add(res)
    session.commit()
    session.refresh(res)
    return {
        "data": {
            "id": str(res.id),
            "part_id": str(res.part_id),
            "service_order_id": str(res.service_order_id),
            "quantity": res.quantity,
            "status": res.status,
        }
    }


@router.get("/scheduling/suggestions")
def scheduling_suggestions(
    _actor: AuthenticatedActor = Depends(require_permission("workshop.assign")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    techs = session.scalars(
        select(User).where(User.role == "TECHNICIAN", User.is_active.is_(True))
    ).all()
    open_tasks = session.scalars(
        select(ServiceTask).where(
            ServiceTask.status.in_(("ASSIGNED", "IN_PROGRESS", "REWORK_REQUIRED"))
        )
    ).all()
    tech_dicts = [
        {"id": str(t.id), "name": t.name, "is_active": t.is_active, "skills": list(t.skills or [])}
        for t in techs
    ]
    task_dicts = [
        {
            "id": str(t.id),
            "task_code": t.display_code,
            "technician_user_id": str(t.assigned_user_id) if t.assigned_user_id else None,
            "required_skill": t.required_skill or "general_service",
        }
        for t in open_tasks
    ]
    return {"data": generate_scheduling_suggestions(tech_dicts, task_dicts)}


@router.post("/services/{sr_id}/complete")
def complete_service_order(
    sr_id: UUID,
    payload: dict[str, Any] = Body(default={}),
    _actor: AuthenticatedActor = Depends(require_permission("workshop.complete")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    so = session.get(ServiceOrder, sr_id)
    if so is None:
        raise HTTPException(status_code=404, detail="Service order not found.")
    tasks = session.scalars(
        select(ServiceTask).where(ServiceTask.service_order_id == sr_id)
    ).all()
    if any(t.status != "COMPLETED" for t in tasks):
        raise HTTPException(
            status_code=409,
            detail="All service tasks must be COMPLETED before closing the service order.",
        )

    now = _now_naive()
    so.status = "COMPLETED"
    so.completed_at = now
    if payload.get("work_summary"):
        so.work_summary = str(payload["work_summary"])
    booking = session.get(Booking, so.booking_id)
    if booking is not None:
        booking.status = "COMPLETED"

    session.commit()
    session.refresh(so)
    return {"data": _serialize_service_order(so)}
