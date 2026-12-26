"""PostgreSQL-backed Unified Dealership Workspace API."""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.permissions import AuthenticatedActor, get_current_actor, require_permission
from app.core.security import hash_password
from app.db.models import (
    Booking,
    BookingAllocation,
    ChatMessage,
    ChatSession,
    Customer,
    Inspection,
    InventoryStock,
    Part,
    PartsReservation,
    RepairProposal,
    ServiceChecklist,
    ServiceOrder,
    ServiceTask,
    ServiceType,
    StaffChatMessage,
    StockMovement,
    User,
    Vehicle,
    VehicleModel,
)
from app.db.session import get_session

router = APIRouter(prefix="/api/dealer", tags=["workspace"])


@router.get("/workspace")
def get_dealer_workspace(
    actor: AuthenticatedActor = Depends(get_current_actor),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    models = session.scalars(select(VehicleModel).order_by(VehicleModel.model_name.asc())).all()
    service_types = session.scalars(select(ServiceType)).all()
    st_by_id = {st.id: st for st in service_types}

    technician_tasks: list[ServiceTask] | None = None
    if actor.role == "TECHNICIAN":
        if actor.role_group not in ("GENERAL", "REPAIR"):
            raise HTTPException(status_code=403, detail="Technician skill group is not configured.")
        technician_tasks = list(session.scalars(
            select(ServiceTask)
            .join(ServiceOrder, ServiceTask.service_order_id == ServiceOrder.id)
            .where(
                ServiceTask.assigned_user_id == actor.id,
                ServiceOrder.service_type.in_((actor.role_group, "BOTH")),
                ServiceTask.task_type == actor.role_group,
            )
        ).all())
        assigned_order_ids = {task.service_order_id for task in technician_tasks}
        assigned_orders = (
            session.scalars(select(ServiceOrder).where(ServiceOrder.id.in_(assigned_order_ids))).all()
            if assigned_order_ids else []
        )
        assigned_booking_ids = {order.booking_id for order in assigned_orders}
        bookings = (
            session.scalars(select(Booking).where(Booking.id.in_(assigned_booking_ids))).all()
            if assigned_booking_ids else []
        )
        customer_ids = {booking.customer_id for booking in bookings}
        vehicle_ids = {booking.vehicle_id for booking in bookings}
        customers = session.scalars(select(Customer).where(Customer.id.in_(customer_ids))).all() if customer_ids else []
        vehicles = session.scalars(select(Vehicle).where(Vehicle.id.in_(vehicle_ids))).all() if vehicle_ids else []
    elif actor.account_type == "CUSTOMER":
        customers = session.scalars(select(Customer).where(Customer.id == actor.id)).all()
        vehicles = session.scalars(select(Vehicle).where(Vehicle.customer_id == actor.id)).all()
        bookings = session.scalars(select(Booking).where(Booking.customer_id == actor.id)).all()
    elif actor.role in ("SERVICE_DESK", "SERVICE_DESK_EXECUTIVE", "SERVICE_MANAGER"):
        customers = session.scalars(select(Customer).order_by(Customer.name.asc())).all()
        vehicles = session.scalars(select(Vehicle).order_by(Vehicle.registration_number.asc())).all()
        bookings = session.scalars(select(Booking).order_by(Booking.booking_date.asc())).all()
    else:
        customers = []
        vehicles = []
        bookings = []

    booking_ids = [b.id for b in bookings]
    allocations = (
        session.scalars(
            select(BookingAllocation).where(BookingAllocation.booking_id.in_(booking_ids))
        ).all()
        if booking_ids
        else []
    )
    service_orders = assigned_orders if technician_tasks is not None else (
        session.scalars(
            select(ServiceOrder).where(ServiceOrder.booking_id.in_(booking_ids))
        ).all()
        if booking_ids
        else []
    )
    sr_ids = [so.id for so in service_orders]
    inspections = (
        session.scalars(select(Inspection).where(Inspection.service_order_id.in_(sr_ids))).all()
        if sr_ids
        else []
    )
    tasks = technician_tasks if technician_tasks is not None else (
        session.scalars(select(ServiceTask).where(ServiceTask.service_order_id.in_(sr_ids))).all()
        if sr_ids
        else []
    )
    checklists = (
        session.scalars(
            select(ServiceChecklist).where(ServiceChecklist.service_order_id.in_(sr_ids))
        ).all()
        if sr_ids
        else []
    )
    proposals = (
        session.scalars(
            select(RepairProposal).where(RepairProposal.service_order_id.in_(sr_ids))
        ).all()
        if sr_ids
        else []
    )
    parts_reservations = (
        session.scalars(
            select(PartsReservation).where(
                PartsReservation.service_order_id.in_(sr_ids),
                PartsReservation.status == "RESERVED",
            )
        ).all()
        if sr_ids and actor.account_type != "CUSTOMER"
        else []
    )
    suggested_part_ids: set[UUID] = set()
    for proposal in proposals:
        for item in proposal.items or []:
            if not isinstance(item, dict):
                continue
            for value in item.get("suggested_part_ids") or []:
                try:
                    suggested_part_ids.add(UUID(str(value)))
                except ValueError:
                    continue
    proposal_part_names = {
        str(part.id): part.name for part in session.scalars(
            select(Part).where(Part.id.in_(suggested_part_ids))
        ).all()
    } if suggested_part_ids else {}

    tech_query = select(User).where(User.role == "TECHNICIAN").order_by(User.name.asc())
    if actor.role == "TECHNICIAN":
        tech_query = tech_query.where(User.id == actor.id)
    parts_requests = (
        session.execute(
            select(PartsReservation, Part)
            .join(Part, PartsReservation.part_id == Part.id)
            .where(PartsReservation.service_order_id.in_(sr_ids))
            .order_by(PartsReservation.created_at.desc())
        ).all()
        if sr_ids
        else []
    )

    techs = session.scalars(tech_query).all() if actor.role in ("TECHNICIAN", "SERVICE_MANAGER") else []
    parts_rows = session.execute(
        select(Part, InventoryStock)
        .outerjoin(InventoryStock, InventoryStock.part_id == Part.id)
        .order_by(Part.part_number.asc())
    ).all() if "inventory.view" in actor.permissions else []
    movements = session.scalars(
        select(StockMovement).order_by(StockMovement.created_at.desc()).limit(200)
    ).all() if actor.role == "INVENTORY_MANAGER" else []

    staff_msgs: list[tuple[StaffChatMessage, User]] = []
    if "chat.staff" in actor.permissions:
        staff_msgs = session.execute(
            select(StaffChatMessage, User)
            .join(User, StaffChatMessage.sender_user_id == User.id)
            .where(or_(
                StaffChatMessage.recipient_user_id.is_(None),
                StaffChatMessage.sender_user_id == actor.id,
                StaffChatMessage.recipient_user_id == actor.id,
            ))
            .order_by(StaffChatMessage.created_at.asc())
        ).all()

    if actor.account_type == "CUSTOMER":
        chat_sessions = session.scalars(
            select(ChatSession).where(
                ChatSession.owner_customer_id == actor.id,
                ChatSession.owner_user_id.is_(None),
            )
        ).all()
    else:
        chat_sessions = session.scalars(
            select(ChatSession).where(
                ChatSession.owner_user_id == actor.id,
                ChatSession.owner_customer_id.is_(None),
            )
        ).all()
    chat_sess_ids = [cs.id for cs in chat_sessions]
    chat_messages = (
        session.scalars(
            select(ChatMessage)
            .where(ChatMessage.session_id.in_(chat_sess_ids))
            .order_by(ChatMessage.created_at.asc())
        ).all()
        if chat_sess_ids
        else []
    )

    return {
        "data": {
            "vehicleModels": [
                {
                    "id": m.code or str(m.id),
                    "db_id": str(m.id),
                    "name": m.model_name,
                    "year_range": m.year_range or "2021–2026",
                    "body_style": m.body_style or m.variant or "Ford",
                    "engine_options": m.engine_options or m.fuel_type,
                }
                for m in models
            ],
            "serviceTypes": [
                {
                    "id": str(st.id),
                    "name": st.name,
                    "category": st.category,
                    "estimated_duration": st.estimated_duration,
                    "base_price": float(st.base_price or 0),
                }
                for st in service_types
            ],
            "customers": [
                {
                    "id": str(c.id),
                    "full_name": c.name,
                    "phone": c.phone or "",
                    "email": c.email or "",
                    "address": c.address or "",
                    "created_at": "",
                }
                for c in customers
            ],
            "vehicles": [
                {
                    "id": str(v.id),
                    "customer_id": str(v.customer_id),
                    "model_id": next(
                        (m.code or str(m.id) for m in models if m.id == v.vehicle_model_id),
                        str(v.vehicle_model_id),
                    ),
                    "vehicle_model_id": str(v.vehicle_model_id),
                    "registration_number": v.registration_number,
                    "vin": v.vin or "",
                    "year": v.manufacturing_year or 2024,
                    "color": v.color or "Oxford White",
                    "odometer_km": v.odometer_km or 0,
                    "created_at": "",
                }
                for v in vehicles
            ],
            "technicians": []
            if actor.account_type == "CUSTOMER"
            else [
                {
                    "id": str(t.id),
                    "name": t.name,
                    "role_group": t.role_group or "GENERAL",
                    "skills": list(t.skills or []),
                    "status": "ACTIVE" if t.is_active else "INACTIVE",
                    "bay_number": t.bay_number or "Bay 01",
                }
                for t in techs
            ],
            "parts": []
            if actor.account_type == "CUSTOMER"
            else [
                {
                    "id": str(p.id),
                    "part_number": p.part_number,
                    "name": p.name,
                    "category": p.category or "engine_mechanical",
                    "compatible_models": list(p.compatible_models or []),
                    "quantity_available": max(
                        0, (s.on_hand_qty if s else 0) - (s.reserved_qty if s else 0)
                    ),
                    "on_hand_qty": s.on_hand_qty if s else 0,
                    "reserved_qty": s.reserved_qty if s else 0,
                    "reorder_threshold": p.reorder_level or 5,
                    "unit_price": float(p.unit_price),
                }
                for p, s in parts_rows
            ],
            "bookings": [
                {
                    "id": str(b.id),
                    "booking_number": b.booking_number or f"BK-{str(b.id)[:6].upper()}",
                    "customer_id": str(b.customer_id),
                    "vehicle_id": str(b.vehicle_id),
                    "service_type_id": str(b.service_type_id),
                    "service_type": (
                        "GENERAL"
                        if st_by_id.get(b.service_type_id)
                        and st_by_id[b.service_type_id].category == "SERVICE"
                        else "BOTH" if st_by_id.get(b.service_type_id)
                        and st_by_id[b.service_type_id].category == "BOTH" else "REPAIR"
                    ),
                    "requested_service_summary": b.customer_concern or "",
                    "source": b.source or "STAFF",
                    "status": b.status,
                    "start_date": b.booking_date.date().isoformat(),
                    "duration_days": b.duration_days or 1,
                    "created_at": b.booking_date.isoformat(),
                    "updated_at": b.booking_date.isoformat(),
                }
                for b in bookings
                if actor.role != "SERVICE_MANAGER"
                or any(so.booking_id == b.id for so in service_orders)
            ],
            "bookingAllocations": [
                {
                    "id": str(a.id),
                    "booking_id": str(a.booking_id),
                    "date": a.allocation_date.isoformat(),
                    "service_type": a.service_category,
                }
                for a in allocations
            ],
            "serviceRecords": [
                {
                    "id": str(so.id),
                    "booking_id": str(so.booking_id),
                    "customer_id": next(
                        (str(b.customer_id) for b in bookings if b.id == so.booking_id), ""
                    ),
                    "vehicle_id": next(
                        (str(b.vehicle_id) for b in bookings if b.id == so.booking_id), ""
                    ),
                    "checked_in_at": so.check_in_at.isoformat(),
                    "odometer_at_check_in": so.odometer,
                    "reported_concern": so.concern or "",
                    "initial_notes": so.initial_notes or "",
                    "status": so.status,
                    "repair_plan_status": so.repair_plan_status,
                    "work_summary": so.work_summary,
                    "completed_at": so.completed_at.isoformat() if so.completed_at else None,
                }
                for so in service_orders
            ],
            "inspections": [
                {
                    "id": str(i.id),
                    "service_record_id": str(i.service_order_id),
                    "technician_user_id": None if actor.account_type == "CUSTOMER" else str(i.technician_user_id),
                    "findings": i.findings or "",
                    "observations": i.observations or "",
                    "repair_category_id": i.repair_category_id or "engine_mechanical",
                    "estimated_days": i.estimated_days or 1,
                    "recommended_part_ids": [] if actor.account_type == "CUSTOMER" else list(i.recommended_part_ids or []),
                    "recorded_at": i.recorded_at.isoformat() if i.recorded_at else None,
                }
                for i in inspections
            ],
            "checklists": [
                {
                    "id": str(c.id),
                    "service_order_id": str(c.service_order_id),
                    "item_key": c.item_key,
                    "label": c.label,
                    "status": c.status,
                    "na_reason": c.na_reason,
                }
                for c in checklists
            ],
            "proposals": [
                {
                    "id": str(p.id),
                    "service_order_id": str(p.service_order_id),
                    "revision_no": p.revision_no,
                    "items": p.items,
                    "estimated_total": float(p.estimated_total),
                    "estimated_days": p.estimated_days,
                    "suggested_parts": list(dict.fromkeys(
                        proposal_part_names[str(part_id)]
                        for item in (p.items or []) if isinstance(item, dict)
                        for part_id in (item.get("suggested_part_ids") or [])
                        if str(part_id) in proposal_part_names
                    )),
                    "manager_status": p.manager_status,
                    "customer_status": p.customer_status,
                }
                for p in proposals
            ],
            "serviceTasks": [] if actor.account_type == "CUSTOMER" else [
                {
                    "id": str(t.id),
                    "task_code": t.display_code,
                    "service_record_id": str(t.service_order_id),
                    "technician_id": str(t.assigned_user_id) if t.assigned_user_id else "",
                    "title": t.description,
                    "category": t.required_skill or "general_service",
                    "status": t.status,
                    "notes": t.completion_notes or "",
                    "rejection_reason": t.rejection_reason,
                    "assigned_at": t.assigned_at.isoformat() if t.assigned_at else None,
                    "completed_at": t.completed_at.isoformat() if t.completed_at else None,
                }
                for t in tasks
            ],
            "stockMovements": []
            if actor.account_type == "CUSTOMER"
            else [
                {
                    "id": str(m.id),
                    "part_id": str(m.part_id),
                    "type": m.transaction_type,
                    "quantity_delta": m.quantity,
                    "reason": m.reason or "",
                    "created_at": m.created_at.isoformat(),
                }
                for m in movements
            ],
            "partsReservations": []
            if actor.account_type == "CUSTOMER"
            else [
                {
                    "id": str(r.id),
                    "service_order_id": str(r.service_order_id),
                    "part_id": str(r.part_id),
                    "quantity": r.quantity,
                    "status": r.status,
                }
                for r in parts_reservations
            ],
            "partsRequests": [] if actor.account_type == "CUSTOMER" else [
                {
                    "id": str(r.id),
                    "part_id": str(r.part_id),
                    "part_number": p.part_number,
                    "part_name": p.name,
                    "service_order_id": str(r.service_order_id),
                    "task_id": str(r.task_id) if r.task_id else None,
                    "quantity": r.quantity,
                    "status": r.status,
                    "created_at": r.created_at.isoformat(),
                }
                for r, p in parts_requests
            ],
            "staffChatMessages": [
                {
                    "id": str(m.id),
                    "channel": m.channel,
                    "sender_user_id": str(m.sender_user_id),
                    "sender_name": u.name,
                    "sender_role": u.role,
                    "message_text": m.message_text,
                    "created_at": m.created_at.isoformat(),
                }
                for m, u in staff_msgs
            ],
            "chatSessions": [
                {
                    "id": str(cs.id),
                    "title": cs.title or "AI Assistant",
                    "session_type": (
                        "SERVICE_ASSISTANCE"
                        if cs.title and "SERVICE_ASSISTANCE" in cs.title
                        else "BOOKING"
                    ),
                    "created_at": "",
                    "updated_at": "",
                }
                for cs in chat_sessions
            ],
            "chatMessages": [
                {
                    "id": str(cm.id),
                    "session_id": str(cm.session_id),
                    "role": "assistant" if cm.sender_type == "AI" else "user",
                    "content": cm.message_text,
                    "created_at": cm.created_at.isoformat(),
                }
                for cm in chat_messages
            ],
        }
    }


@router.post("/customers", status_code=status.HTTP_201_CREATED)
def create_customer_staff(
    payload: dict[str, Any] = Body(...),
    _actor: AuthenticatedActor = Depends(require_permission("customer.create")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    name = str(payload.get("fullName") or payload.get("name") or "").strip()
    email = str(payload.get("email") or "").strip().lower() or None
    phone = str(payload.get("phone") or "").strip() or None
    address = str(payload.get("address") or "").strip() or None
    if not name:
        raise HTTPException(status_code=400, detail="Customer name is required.")
    if email:
        existing = session.scalar(select(Customer).where(Customer.email == email))
        if existing is not None:
            raise HTTPException(status_code=409, detail="Customer email already exists.")
    if phone:
        existing_phone = session.scalar(select(Customer).where(Customer.phone == phone))
        if existing_phone is not None:
            raise HTTPException(status_code=409, detail="Customer phone number already exists.")

    cust = Customer(
        name=name,
        email=email,
        phone=phone,
        address=address,
        password_hash=hash_password("FordCustomer#2026"),
    )
    session.add(cust)
    session.commit()
    session.refresh(cust)
    return {
        "data": {
            "id": str(cust.id),
            "full_name": cust.name,
            "email": cust.email or "",
            "phone": cust.phone or "",
            "address": cust.address or "",
        }
    }


@router.post("/vehicles", status_code=status.HTTP_201_CREATED)
def create_vehicle_staff(
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(require_permission("vehicle.create")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    customer_id = (
        actor.id
        if actor.account_type == "CUSTOMER"
        else UUID(str(payload["customerId"]))
    )
    reg = str(payload.get("registrationNumber") or "").strip().upper()
    if not reg:
        raise HTTPException(status_code=400, detail="registrationNumber is required.")
    if session.scalar(select(Vehicle).where(Vehicle.registration_number == reg)) is not None:
        raise HTTPException(status_code=409, detail="Vehicle registration already exists.")
    vin = str(payload.get("vin") or "").strip().upper() or None
    if vin and session.scalar(select(Vehicle).where(Vehicle.vin == vin)) is not None:
        raise HTTPException(status_code=409, detail="Vehicle VIN already exists.")

    model_key = str(payload.get("modelId") or payload.get("vehicleModelId") or "").strip()
    model = session.scalar(select(VehicleModel).where(VehicleModel.code == model_key))
    if model is None:
        try:
            model = session.get(VehicleModel, UUID(model_key))
        except ValueError:
            model = None
    if model is None:
        raise HTTPException(status_code=404, detail="Vehicle model not found.")

    veh = Vehicle(
        customer_id=customer_id,
        vehicle_model_id=model.id,
        registration_number=reg,
        manufacturing_year=int(payload.get("year") or 2024),
        vin=vin,
        color=str(payload.get("color") or "Oxford White"),
        odometer_km=int(payload.get("odometerKm") or 0),
    )
    session.add(veh)
    session.commit()
    session.refresh(veh)
    return {
        "data": {
            "id": str(veh.id),
            "customer_id": str(veh.customer_id),
            "model_id": model.code or str(model.id),
            "vehicle_model_id": str(veh.vehicle_model_id),
            "registration_number": veh.registration_number,
            "year": veh.manufacturing_year,
            "vin": veh.vin or "",
            "color": veh.color or "Oxford White",
            "odometer_km": veh.odometer_km or 0,
        }
    }


@router.put("/customers/{customer_id}")
def update_customer_staff(
    customer_id: UUID,
    payload: dict[str, Any] = Body(...),
    _actor: AuthenticatedActor = Depends(require_permission("customer.update")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    cust = session.get(Customer, customer_id)
    if cust is None:
        raise HTTPException(status_code=404, detail="Customer not found.")

    if "fullName" in payload or "name" in payload:
        name = str(payload.get("fullName") or payload.get("name") or "").strip()
        if not name:
            raise HTTPException(status_code=400, detail="Customer name is required.")
        cust.name = name

    if "email" in payload:
        email = str(payload.get("email") or "").strip().lower() or None
        if email:
            existing = session.scalar(
                select(Customer).where(Customer.email == email, Customer.id != customer_id)
            )
            if existing is not None:
                raise HTTPException(status_code=409, detail="Customer email already exists.")
        cust.email = email

    if "phone" in payload:
        phone = str(payload.get("phone") or "").strip() or None
        if phone:
            existing_phone = session.scalar(
                select(Customer).where(Customer.phone == phone, Customer.id != customer_id)
            )
            if existing_phone is not None:
                raise HTTPException(status_code=409, detail="Customer phone number already exists.")
        cust.phone = phone

    if "address" in payload:
        cust.address = str(payload.get("address") or "").strip() or None

    session.commit()
    session.refresh(cust)
    return {
        "data": {
            "id": str(cust.id),
            "full_name": cust.name,
            "email": cust.email or "",
            "phone": cust.phone or "",
            "address": cust.address or "",
        }
    }


@router.put("/vehicles/{vehicle_id}")
def update_vehicle_staff(
    vehicle_id: UUID,
    payload: dict[str, Any] = Body(...),
    _actor: AuthenticatedActor = Depends(require_permission("vehicle.update")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    veh = session.get(Vehicle, vehicle_id)
    if veh is None:
        raise HTTPException(status_code=404, detail="Vehicle not found.")

    if "registrationNumber" in payload:
        reg = str(payload.get("registrationNumber") or "").strip().upper()
        if not reg:
            raise HTTPException(status_code=400, detail="registrationNumber is required.")
        if session.scalar(
            select(Vehicle).where(Vehicle.registration_number == reg, Vehicle.id != vehicle_id)
        ) is not None:
            raise HTTPException(status_code=409, detail="Vehicle registration already exists.")
        veh.registration_number = reg

    if "vin" in payload:
        vin = str(payload.get("vin") or "").strip().upper() or None
        if vin and session.scalar(
            select(Vehicle).where(Vehicle.vin == vin, Vehicle.id != vehicle_id)
        ) is not None:
            raise HTTPException(status_code=409, detail="Vehicle VIN already exists.")
        veh.vin = vin

    if "modelId" in payload or "vehicleModelId" in payload:
        model_key = str(payload.get("modelId") or payload.get("vehicleModelId") or "").strip()
        model = session.scalar(select(VehicleModel).where(VehicleModel.code == model_key))
        if model is None:
            try:
                model = session.get(VehicleModel, UUID(model_key))
            except ValueError:
                model = None
        if model is None:
            raise HTTPException(status_code=404, detail="Vehicle model not found.")
        veh.vehicle_model_id = model.id

    if "year" in payload and payload["year"] is not None:
        veh.manufacturing_year = int(payload["year"])
    if "color" in payload:
        veh.color = str(payload.get("color") or "Oxford White")
    if "odometerKm" in payload and payload["odometerKm"] is not None:
        odo = int(payload["odometerKm"])
        if odo < 0:
            raise HTTPException(status_code=400, detail="odometerKm must be non-negative.")
        veh.odometer_km = odo

    session.commit()
    session.refresh(veh)
    model = session.get(VehicleModel, veh.vehicle_model_id)
    return {
        "data": {
            "id": str(veh.id),
            "customer_id": str(veh.customer_id),
            "model_id": (model.code if model else None) or str(veh.vehicle_model_id),
            "vehicle_model_id": str(veh.vehicle_model_id),
            "registration_number": veh.registration_number,
            "year": veh.manufacturing_year,
            "vin": veh.vin or "",
            "color": veh.color or "Oxford White",
            "odometer_km": veh.odometer_km or 0,
        }
    }
