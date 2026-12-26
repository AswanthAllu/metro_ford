"""PostgreSQL-backed Workshop, Inspection, Parts Reservation, and Scheduling API."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.agents.service_manager_agent import ServiceManagerAgent
from app.agents.service_manager_agent.tools import ServiceManagerTools
from app.config import Settings, get_settings
from app.core.permissions import AuthenticatedActor, require_permission
from app.core.workshop_access import require_assigned_order, require_assigned_task
from app.db.models import (
    Approval,
    Booking,
    BookingAllocation,
    ChatMessage,
    ChatSession,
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
from app.services.inspection_service import build_ai_repair_recommendation
from app.services.scheduling_service import generate_scheduling_suggestions
from app.services.service_conversion import convert_to_service_plus
from app.repositories.booking import BookingRepository

router = APIRouter(prefix="/api/workshop", tags=["workshop"])

class ConversionRequest(BaseModel):
    start_date: date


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
    _actor: AuthenticatedActor = Depends(require_permission("workshop.check_in")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    raw_booking_id = str(payload.get("booking_id") or "").strip()
    if not raw_booking_id:
        raise HTTPException(status_code=400, detail="booking_id is required.")
    booking_uuid = UUID(raw_booking_id)

    booking = session.get(Booking, booking_uuid)
    if booking is None:
        raise HTTPException(status_code=404, detail="Booking not found.")
    if booking.status in ("CANCELLED", "COMPLETED"):
        raise HTTPException(
            status_code=409,
            detail=f"Cannot check in a booking with status {booking.status}.",
        )

    existing = session.scalar(
        select(ServiceOrder).where(ServiceOrder.booking_id == booking_uuid)
    )
    if existing is not None:
        raise HTTPException(
            status_code=409,
            detail="Service order already exists for this booking.",
        )

    odometer = int(payload.get("odometer") or 0)
    if odometer < 0:
        raise HTTPException(status_code=400, detail="Odometer reading must be non-negative.")

    st = session.get(ServiceType, booking.service_type_id)
    inferred_type = "GENERAL" if (st is None or st.category == "SERVICE") else "REPAIR"
    service_type = str(payload.get("service_type") or inferred_type).upper()
    if service_type not in ("GENERAL", "REPAIR"):
        service_type = inferred_type

    now = _now_naive()
    so = ServiceOrder(
        booking_id=booking_uuid,
        odometer=odometer,
        concern=str(payload.get("concern") or booking.customer_concern or ""),
        initial_notes=str(payload.get("initial_notes") or ""),
        service_type=service_type,
        status="CHECKED_IN",
        repair_plan_status="NOT_REQUIRED" if service_type == "GENERAL" else "PENDING_INSPECTION",
        check_in_at=now,
    )
    booking.status = "CHECKED_IN"
    vehicle = session.get(Vehicle, booking.vehicle_id)
    if vehicle is not None and odometer > (vehicle.odometer_km or 0):
        vehicle.odometer_km = odometer
    session.add(so)
    session.flush()

    default_items = (
        [
            ("oil_change", "Engine Oil Change"),
            ("filter_replacement", "Filter Replacement"),
            ("ac_inspection", "AC Inspection"),
            ("general_inspection", "General Inspection"),
        ]
        if service_type == "GENERAL"
        else [
            ("fault_verification", "Fault Verification & Root Cause Check"),
            ("torque_fastener_check", "Torque & Fastener Safety Check"),
            ("road_test", "Post-Repair Road Test & Final QC"),
        ]
    )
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
    actor: AuthenticatedActor = Depends(require_permission("workshop.view")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    require_assigned_order(session, actor, sr_id)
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
    actor: AuthenticatedActor = Depends(require_permission("workshop.execute")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    require_assigned_order(session, actor, sr_id)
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
    if so.status == "COMPLETED" or so.service_type == "BOTH":
        raise HTTPException(status_code=409, detail="Cannot alter inspection for a completed or converted service.")
    findings_text = str(payload.get("physicalFindings") or payload.get("issueDescription") or "")
    observations_text = str(payload.get("diagnosticObservations") or "")
    category_id = str(payload.get("repairCategoryId") or "engine_mechanical")
    existing_insp = session.scalar(
        select(Inspection)
        .where(Inspection.service_order_id == sr_id)
        .order_by(Inspection.recorded_at.desc())
    )
    if (
        existing_insp is not None
        and (existing_insp.findings or "") == findings_text
        and (existing_insp.observations or "") == observations_text
        and (existing_insp.repair_category_id or "engine_mechanical") == category_id
    ):
        raise HTTPException(status_code=409, detail="An identical inspection has already been recorded for this service order.")

    require_assigned_order(session, actor, sr_id)
    tech_id = actor.id
    if payload.get("technician_user_id") and actor.role != "TECHNICIAN":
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
    _actor: AuthenticatedActor = Depends(require_permission("workshop.approve_repair_plan")),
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


@router.get("/ai-chat")
def get_service_manager_ai_chat(
    actor: AuthenticatedActor = Depends(require_permission("workshop.inspect")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    chat_session = session.scalar(
        select(ChatSession).where(
            ChatSession.owner_user_id == actor.id,
            ChatSession.title == "Service Manager AI Advisor",
        )
    )
    if chat_session is None:
        return {"data": {"messages": []}}
    rows = session.scalars(
        select(ChatMessage)
        .where(ChatMessage.session_id == chat_session.id)
        .order_by(ChatMessage.created_at.asc())
    ).all()
    return {
        "data": {
            "messages": [
                {
                    "role": "assistant" if m.sender_type == "AI" else "user",
                    "content": m.message_text,
                }
                for m in rows
            ]
        }
    }


@router.post("/ai-chat")
def service_manager_ai_chat(
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(require_permission("workshop.inspect")),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    messages = list(payload.get("messages") or [])
    if not messages:
        raise HTTPException(status_code=422, detail="messages must not be empty.")
    last_text = str(messages[-1].get("content") or "").strip()
    if not last_text:
        raise HTTPException(status_code=422, detail="Last message content is required.")

    chat_session = session.scalar(
        select(ChatSession).where(
            ChatSession.owner_user_id == actor.id,
            ChatSession.title == "Service Manager AI Advisor",
        )
    )
    if chat_session is None:
        chat_session = ChatSession(
            owner_customer_id=None,
            owner_user_id=actor.id,
            title="Service Manager AI Advisor",
        )
        session.add(chat_session)
        session.commit()
        session.refresh(chat_session)

    prior_rows = session.scalars(
        select(ChatMessage)
        .where(ChatMessage.session_id == chat_session.id)
        .order_by(ChatMessage.created_at.asc())
    ).all()
    history = (
        [
            {
                "role": "assistant" if m.sender_type == "AI" else "user",
                "content": m.message_text,
            }
            for m in prior_rows
        ]
        if prior_rows
        else [
            {"role": str(m.get("role") or "user"), "content": str(m.get("content") or "")}
            for m in messages[:-1]
        ]
    )

    sr_id = str(payload.get("service_order_id") or "").strip() or None
    reply = ServiceManagerAgent(session, settings).respond(
        message_text=last_text,
        history=history,
        service_order_id=sr_id,
        manager_user_id=str(actor.id),
    )

    if not reply.startswith("[Vertex AI error:"):
        now = _now_naive()
        session.add(
            ChatMessage(
                session_id=chat_session.id,
                sender_type="STAFF",
                sender_id=actor.id,
                agent_name=None,
                message_text=last_text,
                created_at=now,
            )
        )
        session.add(
            ChatMessage(
                session_id=chat_session.id,
                sender_type="AI",
                sender_id=None,
                agent_name="SERVICE_MANAGER_ADVISOR",
                message_text=reply,
                created_at=now,
            )
        )
        session.commit()

    return {"data": {"reply": reply}}


@router.post("/services/{sr_id}/parts/release")
def release_service_order_parts(
    sr_id: UUID,
    payload: dict[str, Any] = Body(default={}),
    _actor: AuthenticatedActor = Depends(require_permission("workshop.assign")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    res = ServiceManagerTools(session).release_unused_parts_for_order(
        str(sr_id),
        payload.get("part_number"),
    )
    if not res.get("ok"):
        raise HTTPException(status_code=404, detail=res.get("error", "Release failed."))
    return {"data": res}


@router.post("/services/{sr_id}/repair-plan/revise", status_code=status.HTTP_201_CREATED)
def revise_repair_plan(
    sr_id: UUID,
    payload: dict[str, Any] = Body(...),
    _actor: AuthenticatedActor = Depends(require_permission("workshop.approve_repair_plan")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    so = session.scalar(select(ServiceOrder).where(ServiceOrder.id == sr_id).with_for_update())
    if so is None:
        raise HTTPException(status_code=404, detail="Service order not found.")
    if so.status == "COMPLETED" or so.service_type == "BOTH":
        raise HTTPException(status_code=409, detail="Cannot revise the plan for this service order.")

    max_rev = session.scalar(
        select(func.max(RepairProposal.revision_no)).where(
            RepairProposal.service_order_id == sr_id
        )
    )
    next_rev = int(max_rev or 0) + 1
    items = list(payload.get("items") or [])
    if so.service_type == "GENERAL":
        if session.scalar(select(Inspection.id).where(Inspection.service_order_id == sr_id)) is None:
            raise HTTPException(status_code=409, detail="Record an inspection before creating a repair proposal.")
        if not items or not all(
            isinstance(item, dict) and isinstance(item.get("description"), str)
            and item["description"].strip() and isinstance(item.get("category"), str)
            and item["category"].strip()
            for item in items
        ):
            raise HTTPException(status_code=400, detail="Each repair item needs a description and required skill.")
        if payload.get("estimated_days") not in (2, 3):
            raise HTTPException(status_code=400, detail="Repair duration must be two or three days.")
        item_keys = [(item["description"].strip(), item["category"].strip()) for item in items]
        if len(set(item_keys)) != len(item_keys):
            raise HTTPException(status_code=400, detail="Repair proposal items must be distinct.")
        for item, (description, category) in zip(items, item_keys):
            item["description"] = description
            item["category"] = category
        part_ids: set[UUID] = set()
        for item in items:
            values = item.get("suggested_part_ids", [])
            if not isinstance(values, list):
                raise HTTPException(status_code=400, detail="Suggested parts must be a list.")
            try:
                part_ids.update(UUID(str(value)) for value in values)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail="Suggested part IDs must be valid UUIDs.") from exc
        if part_ids:
            found = set(session.scalars(select(Part.id).where(Part.id.in_(part_ids))).all())
            if found != part_ids:
                raise HTTPException(status_code=400, detail="A suggested part does not exist.")
    try:
        est_total = (
            Decimal(str(payload["estimated_total"]))
            if payload.get("estimated_total") is not None
            else sum((Decimal(str(i.get("estimated_cost") or 0)) for i in items), Decimal("0"))
        )
        if not est_total.is_finite() or est_total < 0:
            raise InvalidOperation
    except (InvalidOperation, ValueError) as exc:
        raise HTTPException(status_code=400, detail="Estimated cost must be a non-negative number.") from exc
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
    actor: AuthenticatedActor = Depends(require_permission("workshop.approve_repair_plan")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    so = session.scalar(select(ServiceOrder).where(ServiceOrder.id == sr_id).with_for_update())
    if so is None:
        raise HTTPException(status_code=404, detail="Service order not found.")

    requested_decision = str(payload.get("decision") or "").upper()
    if requested_decision not in ("APPROVE", "REJECT"):
        raise HTTPException(status_code=400, detail="Decision must be APPROVE or REJECT.")
    latest_prop = session.scalar(
        select(RepairProposal)
        .where(RepairProposal.service_order_id == sr_id)
        .order_by(RepairProposal.revision_no.desc())
        .with_for_update()
    )
    if latest_prop is None or latest_prop.manager_status != "PENDING" or so.status == "COMPLETED":
        raise HTTPException(status_code=409, detail="There is no pending repair proposal to review.")
    if requested_decision == "APPROVE" and so.service_type == "GENERAL" and latest_prop.customer_status != "APPROVED":
        raise HTTPException(
            status_code=409,
            detail="Customer approval is required before manager approval.",
        )
    decision = "REJECTED" if requested_decision == "REJECT" else "APPROVED"
    so.repair_plan_status = decision
    latest_prop.manager_status = decision
    session.add(Approval(
        service_order_id=sr_id, proposal_id=latest_prop.id, task_id=None,
        approval_type="PROPOSAL_MANAGER", actor_user_id=actor.id, actor_customer_id=None,
        decision=decision, reason=str(payload.get("reason") or "") or None, decided_at=_now_naive(),
    ))
    session.commit()
    return {"data": {"service_order_id": str(sr_id), "repair_plan_status": decision}}

@router.get("/services/{sr_id}/conversion-capacity")
def conversion_capacity(
    sr_id: UUID,
    start_date: date,
    actor: AuthenticatedActor = Depends(require_permission("workshop.approve_repair_plan")),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    if actor.role != "SERVICE_MANAGER":
        raise HTTPException(status_code=403, detail="Only a Service Manager can review conversion capacity.")
    order = session.get(ServiceOrder, sr_id)
    if order is None:
        raise HTTPException(status_code=404, detail="Service order not found.")
    proposal = session.scalar(
        select(RepairProposal).where(RepairProposal.service_order_id == sr_id)
        .order_by(RepairProposal.revision_no.desc())
    )
    if proposal is None or proposal.estimated_days not in (2, 3):
        raise HTTPException(status_code=409, detail="A proposal with a two- or three-day duration is required.")
    booking = session.get(Booking, order.booking_id)
    if start_date < date.today() or start_date < booking.booking_date.date():
        raise HTTPException(status_code=422, detail="Repair start date cannot be before today or the booking date.")
    repo = BookingRepository(session)
    limit = min(5, settings.repair_daily_capacity)
    days = []
    for offset in range(proposal.estimated_days):
        day = start_date + timedelta(days=offset)
        used = repo.count_active_by_date_and_categories(day, ("REPAIR", "BOTH"))
        days.append({"date": day.isoformat(), "available": max(0, limit - used), "limit": limit})
    return {"data": days}


@router.post("/services/{sr_id}/convert")
def convert_service(
    sr_id: UUID,
    payload: ConversionRequest,
    actor: AuthenticatedActor = Depends(require_permission("workshop.approve_repair_plan")),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    if actor.role != "SERVICE_MANAGER":
        raise HTTPException(status_code=403, detail="Only a Service Manager can convert a service.")
    booking = convert_to_service_plus(session, sr_id, payload.start_date, settings.repair_daily_capacity)
    session.commit()
    return {"data": {"booking_id": str(booking.id), "service_type": "BOTH", "duration_days": booking.duration_days}}


@router.post("/services/{sr_id}/assign", status_code=status.HTTP_201_CREATED)
def assign_task(
    sr_id: UUID,
    payload: dict[str, Any] = Body(...),
    _actor: AuthenticatedActor = Depends(require_permission("workshop.assign")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    so = session.scalar(select(ServiceOrder).where(ServiceOrder.id == sr_id).with_for_update())
    if so is None:
        raise HTTPException(status_code=404, detail="Service order not found.")
    if so.status == "COMPLETED":
        raise HTTPException(status_code=409, detail="Cannot assign work to a completed service order.")

    tech_uuid = UUID(str(payload["technician_user_id"]))
    tech = session.scalar(select(User).where(User.id == tech_uuid).with_for_update())
    if tech is None or not tech.is_active:
        raise HTTPException(status_code=404, detail="Active technician not found.")
    if tech.role != "TECHNICIAN" or (
        tech.role_group != so.service_type and not (
            so.service_type == "BOTH" and tech.role_group in ("GENERAL", "REPAIR")
        )
    ):
        raise HTTPException(status_code=403, detail="Technician skill group does not match this service order.")

    if so.service_type == "REPAIR" or (so.service_type == "BOTH" and tech.role_group == "REPAIR"):
        proposal = session.scalar(
            select(RepairProposal)
            .where(RepairProposal.service_order_id == sr_id)
            .order_by(RepairProposal.revision_no.desc())
        )
        if proposal is None or proposal.manager_status != "APPROVED" or proposal.customer_status != "APPROVED":
            raise HTTPException(status_code=409, detail="Manager and customer approval are required before assigning repair work.")

    if so.service_type == "BOTH" and tech.role_group == "GENERAL":
        skill = str(payload.get("required_skill") or "general_service")
        if skill != "general_service":
            raise HTTPException(
                status_code=403,
                detail="General Service technicians cannot be assigned repair-category tasks.",
            )

    if so.service_type == "BOTH" and tech.role_group == "REPAIR":
        skill = str(payload.get("required_skill") or "")
        if not skill or skill not in (tech.skills or []):
            raise HTTPException(status_code=403, detail="Technician does not have the required repair skill.")
        if not any(
            isinstance(item, dict)
            and item.get("category") == skill
            and item.get("description") == payload.get("title")
            for item in (proposal.items or [])
        ):
            raise HTTPException(status_code=409, detail="Repair task must match an approved proposal item.")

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

    booking = session.get(Booking, so.booking_id)
    service_day = booking.booking_date.date() if booking else so.check_in_at.date()
    so_days = (
        set(
            session.scalars(
                select(BookingAllocation.allocation_date).where(
                    BookingAllocation.booking_id == booking.id
                )
            ).all()
        )
        if booking
        else set()
    ) or {service_day}

    tech_active_tasks = session.scalars(
        select(ServiceTask).where(
            ServiceTask.assigned_user_id == tech_uuid,
            ServiceTask.service_order_id != sr_id,
            ServiceTask.status != "COMPLETED",
        )
    ).all()
    for t in tech_active_tasks:
        other_so = session.get(ServiceOrder, t.service_order_id)
        other_bk = session.get(Booking, other_so.booking_id) if other_so else None
        other_days = (
            set(
                session.scalars(
                    select(BookingAllocation.allocation_date).where(
                        BookingAllocation.booking_id == other_bk.id
                    )
                ).all()
            )
            if other_bk
            else set()
        ) or ({other_bk.booking_date.date()} if other_bk else ({other_so.check_in_at.date()} if other_so else set()))
        if so_days & other_days:
            raise HTTPException(
                status_code=409,
                detail="Technician is already assigned to another vehicle on an overlapping day.",
            )

    now = _now_naive()
    task = ServiceTask(
        service_order_id=sr_id,
        description=title,
        task_type=tech.role_group if so.service_type == "BOTH" else so.service_type,
        required_skill=str(payload.get("required_skill") or "general_service"),
        assigned_user_id=tech_uuid,
        status="ASSIGNED",
        assigned_at=now,
    )
    so.status = "IN_PROGRESS"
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
    task = session.scalar(select(ServiceTask).where(ServiceTask.id == task_id).with_for_update())
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found.")

    require_assigned_task(session, actor, task)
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

    transitions = {
        "ASSIGNED": {"ASSIGNED", "IN_PROGRESS", "PENDING_APPROVAL"},
        "IN_PROGRESS": {"IN_PROGRESS", "PENDING_APPROVAL"},
        "REWORK_REQUIRED": {"REWORK_REQUIRED", "IN_PROGRESS", "PENDING_APPROVAL"},
    }
    if next_status not in transitions.get(task.status, set()):
        raise HTTPException(status_code=409, detail="Invalid task status transition.")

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
    task = session.scalar(select(ServiceTask).where(ServiceTask.id == task_id).with_for_update())
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found.")
    if task.assigned_user_id == actor.id:
        raise HTTPException(
            status_code=403,
            detail="Technicians cannot approve or reject their own tasks.",
        )

    decision = str(payload.get("decision") or "").upper()
    if decision not in ("APPROVE", "REJECT"):
        raise HTTPException(status_code=400, detail="Decision must be APPROVE or REJECT.")
    if task.status != "PENDING_APPROVAL":
        raise HTTPException(status_code=409, detail="Only submitted tasks can be reviewed.")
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

    require_assigned_task(session, actor, task)
    part_id = UUID(str(payload["part_id"]))
    quantity = int(payload.get("quantity") or 1)
    if quantity <= 0:
        raise HTTPException(status_code=400, detail="Quantity must be positive.")

    action_type = str(payload.get("action_type") or "REPLACED").upper()
    idem_key = payload.get("idempotency_key")

    stock = session.scalar(
        select(InventoryStock)
        .where(InventoryStock.part_id == part_id)
        .with_for_update()
    )
    if stock is None:
        raise HTTPException(status_code=404, detail="Part stock not found.")

    if idem_key:
        existing_mov = session.scalar(
            select(StockMovement).where(StockMovement.idempotency_key == str(idem_key))
        )
        if existing_mov is not None:
            return {
                "data": {
                    "deduplicated": True,
                    "on_hand_qty": stock.on_hand_qty,
                    "movement": None,
                }
            }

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
    actor: AuthenticatedActor = Depends(require_permission("workshop.assign")),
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


@router.get("/manager-dashboard")
def get_service_manager_dashboard(
    actor: AuthenticatedActor = Depends(require_permission("workshop.view")),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    if actor.role not in ("SERVICE_MANAGER", "ADMIN"):
        raise HTTPException(status_code=403, detail="Service Manager access required.")

    today = date.today()
    bookings = session.scalars(select(Booking)).all()
    orders = session.scalars(select(ServiceOrder)).all()
    tasks = session.scalars(select(ServiceTask)).all()
    inspected_sr_ids = set(session.scalars(select(Inspection.service_order_id)).all())

    all_props = session.scalars(
        select(RepairProposal).order_by(RepairProposal.revision_no.desc())
    ).all()
    latest_prop_by_sr: dict[UUID, RepairProposal] = {}
    for prop in all_props:
        if prop.service_order_id not in latest_prop_by_sr:
            latest_prop_by_sr[prop.service_order_id] = prop

    todays_appointments = sum(
        1 for b in bookings if b.booking_date.date() == today and b.status != "CANCELLED"
    )
    checked_in_vehicles = sum(1 for so in orders if so.status == "CHECKED_IN")
    awaiting_inspection = sum(
        1 for so in orders if so.status != "COMPLETED" and so.id not in inspected_sr_ids
    )

    active_order_ids = {so.id for so in orders if so.status != "COMPLETED"}
    pending_repair_proposals = sum(
        1
        for sr_id, p in latest_prop_by_sr.items()
        if sr_id in active_order_ids and (p.customer_status == "PENDING" or p.manager_status == "PENDING")
    )
    customer_approvals_pending = sum(
        1
        for sr_id, p in latest_prop_by_sr.items()
        if sr_id in active_order_ids and p.customer_status == "PENDING"
    )
    manager_approvals_pending = sum(
        1
        for sr_id, p in latest_prop_by_sr.items()
        if sr_id in active_order_ids and p.manager_status == "PENDING"
    )

    active_tasks = [t for t in tasks if t.status != "COMPLETED"]
    technician_assignments = len(active_tasks)
    active_general_jobs = sum(1 for t in active_tasks if t.task_type == "GENERAL")
    active_repair_jobs = sum(1 for t in active_tasks if t.task_type == "REPAIR")
    tasks_awaiting_review = sum(1 for t in tasks if t.status == "PENDING_APPROVAL")
    jobs_awaiting_rework = sum(1 for t in tasks if t.status == "REWORK_REQUIRED")
    completed_services = sum(1 for so in orders if so.status == "COMPLETED")

    repo = BookingRepository(session)
    gs_limit = settings.general_service_daily_capacity
    rep_limit = min(5, settings.repair_daily_capacity)
    capacity_overview = []
    for offset in range(4):
        day = today + timedelta(days=offset)
        gs_used = repo.count_active_by_date_and_categories(day, ("SERVICE", "BOTH"))
        rep_used = repo.count_active_by_date_and_categories(day, ("REPAIR", "BOTH"))
        capacity_overview.append({
            "date": day.isoformat(),
            "generalUsed": gs_used,
            "generalLimit": gs_limit,
            "generalAvailable": max(0, gs_limit - gs_used),
            "repairUsed": rep_used,
            "repairLimit": rep_limit,
            "repairAvailable": max(0, rep_limit - rep_used),
        })

    # Read-only operational alerts (no autonomous approvals or assignments)
    assigned_sr_ids = {t.service_order_id for t in tasks}
    unassigned_orders = sum(
        1 for so in orders if so.status != "COMPLETED" and so.id not in assigned_sr_ids
    )
    overdue_orders = sum(
        1
        for so in orders
        if so.status != "COMPLETED" and so.check_in_at.date() < today
    )
    capacity_conflicts = [c["date"] for c in capacity_overview if c["repairAvailable"] == 0 or c["generalAvailable"] == 0]
    alerts: list[dict[str, str]] = []
    if overdue_orders:
        alerts.append({"kind": "OVERDUE", "message": f"{overdue_orders} active service order(s) checked in before today."})
    if unassigned_orders:
        alerts.append({"kind": "UNASSIGNED", "message": f"{unassigned_orders} active service order(s) have no technician tasks assigned yet."})
    if tasks_awaiting_review:
        alerts.append({"kind": "REVIEW", "message": f"{tasks_awaiting_review} submitted technician task(s) await manager review."})
    if manager_approvals_pending:
        alerts.append({"kind": "APPROVAL", "message": f"{manager_approvals_pending} repair proposal(s) await manager review."})
    if capacity_conflicts:
        alerts.append({"kind": "CAPACITY", "message": f"Full bay capacity reached on: {', '.join(capacity_conflicts)}."})

    return {
        "data": {
            "todaysAppointments": todays_appointments,
            "checkedInVehicles": checked_in_vehicles,
            "awaitingInspection": awaiting_inspection,
            "pendingRepairProposals": pending_repair_proposals,
            "customerApprovalsPending": customer_approvals_pending,
            "managerApprovalsPending": manager_approvals_pending,
            "technicianAssignments": technician_assignments,
            "activeGeneralJobs": active_general_jobs,
            "activeRepairJobs": active_repair_jobs,
            "tasksAwaitingReview": tasks_awaiting_review,
            "jobsAwaitingRework": jobs_awaiting_rework,
            "completedServices": completed_services,
            "capacityOverview": capacity_overview,
            "alerts": alerts,
        }
    }


@router.post("/services/{sr_id}/complete")
def complete_service_order(
    sr_id: UUID,
    payload: dict[str, Any] = Body(default={}),
    _actor: AuthenticatedActor = Depends(require_permission("workshop.complete")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    so = session.scalar(select(ServiceOrder).where(ServiceOrder.id == sr_id).with_for_update())
    if so is None:
        raise HTTPException(status_code=404, detail="Service order not found.")
    if so.status == "COMPLETED":
        raise HTTPException(status_code=409, detail="Service order is already completed.")
    tasks = session.scalars(
        select(ServiceTask).where(ServiceTask.service_order_id == sr_id)
    ).all()
    if not tasks or any(t.status != "COMPLETED" or t.manager_approved_at is None for t in tasks):
        raise HTTPException(
            status_code=409,
            detail="At least one task is required and all service tasks must be manager-approved before completion.",
        )
    checklist = session.scalars(
        select(ServiceChecklist).where(ServiceChecklist.service_order_id == sr_id)
    ).all()
    if any(
        item.is_required and (
            item.status not in ("COMPLETED", "NOT_APPLICABLE")
            or (item.status == "NOT_APPLICABLE" and not (item.na_reason or "").strip())
        )
        for item in checklist
    ):
        raise HTTPException(status_code=409, detail="Required checklist items must be completed before closing the service order.")
    proposal = session.scalar(
        select(RepairProposal)
        .where(RepairProposal.service_order_id == sr_id)
        .order_by(RepairProposal.revision_no.desc())
    )
    if proposal is not None and (
        proposal.manager_status == "PENDING"
        or (proposal.manager_status == "APPROVED" and proposal.customer_status == "PENDING")
    ):
        raise HTTPException(status_code=409, detail="The repair proposal must be decided before completing service.")
    if so.service_type == "REPAIR" and (
        proposal is None or proposal.manager_status != "APPROVED" or proposal.customer_status != "APPROVED"
    ):
        raise HTTPException(status_code=409, detail="Approved repair work is required before completing service.")
    if so.service_type == "BOTH" and (
        proposal is None or proposal.manager_status != "APPROVED" or proposal.customer_status != "APPROVED"
        or not proposal.items
        or any(
            not isinstance(item, dict) or not any(
                task.task_type == "REPAIR" and task.description == item.get("description")
                and task.required_skill == item.get("category") and task.status == "COMPLETED"
                and task.manager_approved_at is not None
                for task in tasks
            )
            for item in proposal.items
        )
    ):
        raise HTTPException(status_code=409, detail="All approved repair items need manager-approved tasks before completing service.")

    now = _now_naive()
    so.status = "COMPLETED"
    so.completed_at = now
    if payload.get("work_summary"):
        so.work_summary = str(payload["work_summary"])
    booking = session.get(Booking, so.booking_id)
    if booking is not None:
        booking.status = "COMPLETED"

    # Free any unused RESERVED parts back to available warehouse stock
    unused_reservations = session.scalars(
        select(PartsReservation).where(
            PartsReservation.service_order_id == sr_id,
            PartsReservation.status == "RESERVED",
        )
    ).all()
    for res in unused_reservations:
        stock = session.scalar(
            select(InventoryStock).where(InventoryStock.part_id == res.part_id)
        )
        if stock is not None:
            stock.reserved_qty = max(0, stock.reserved_qty - res.quantity)
        res.status = "RELEASED"

    session.commit()
    session.refresh(so)
    return {"data": _serialize_service_order(so)}
