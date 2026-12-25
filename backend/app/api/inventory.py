"""PostgreSQL-backed Inventory Management API with RBAC."""

from datetime import UTC, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.permissions import AuthenticatedActor, require_permission
from app.core.workshop_access import require_assigned_task
from app.db.models import (
    Booking,
    InventoryStock,
    Part,
    PartsReservation,
    ServiceOrder,
    ServiceTask,
    StockMovement,
    User,
    Vehicle,
)
from app.db.session import get_session

router = APIRouter(prefix="/api/inventory", tags=["inventory"])


def _consumed_map(session: Session) -> dict[UUID, int]:
    rows = session.execute(
        select(StockMovement.part_id, func.coalesce(func.sum(-StockMovement.quantity), 0))
        .where(StockMovement.transaction_type == "SERVICE_DEDUCTION")
        .group_by(StockMovement.part_id)
    ).all()
    return {pid: int(qty or 0) for pid, qty in rows}


def _enriched_part(part: Part, stock: InventoryStock | None, consumed_qty: int = 0) -> dict[str, Any]:
    on_hand = int(stock.on_hand_qty) if stock else 0
    reserved = int(stock.reserved_qty) if stock else 0
    available = max(0, on_hand - reserved)
    reorder_level = int(part.reorder_level or 5)
    return {
        "id": str(part.id),
        "part_number": part.part_number,
        "name": part.name,
        "description": part.description or "",
        "category": part.category or "engine_mechanical",
        "unit_price": float(part.unit_price),
        "compatible_models": list(part.compatible_models or []),
        "reorder_level": reorder_level,
        "on_hand_qty": on_hand,
        "reserved_qty": reserved,
        "available_qty": available,
        "consumed_qty": consumed_qty,
        "is_low_stock": available <= reorder_level,
        "is_out_of_stock": available == 0,
        "is_active": bool(part.is_active),
    }


@router.get("/dashboard")
def get_inventory_dashboard(
    actor: AuthenticatedActor = Depends(require_permission("inventory.view")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    if actor.role not in ("INVENTORY_MANAGER", "ADMIN", "SERVICE_MANAGER"):
        raise HTTPException(status_code=403, detail="Staff inventory view required.")
    rows = session.execute(
        select(Part, InventoryStock)
        .outerjoin(InventoryStock, InventoryStock.part_id == Part.id)
    ).all()
    consumed = _consumed_map(session)
    parts = [_enriched_part(p, s, consumed.get(p.id, 0)) for p, s in rows]

    pending_requests = int(
        session.scalar(
            select(func.count(PartsReservation.id)).where(PartsReservation.status == "PENDING")
        )
        or 0
    )
    recent_movs = session.scalars(
        select(StockMovement).order_by(StockMovement.created_at.desc()).limit(15)
    ).all()

    return {
        "data": {
            "totalParts": len(parts),
            "activeParts": sum(1 for p in parts if p["is_active"]),
            "availableStock": sum(p["available_qty"] for p in parts),
            "reservedStock": sum(p["reserved_qty"] for p in parts),
            "consumedStock": sum(p["consumed_qty"] for p in parts),
            "lowStockParts": sum(1 for p in parts if p["is_low_stock"]),
            "outOfStockParts": sum(1 for p in parts if p["is_out_of_stock"]),
            "pendingRequests": pending_requests,
            "recentMovements": [
                {
                    "id": str(m.id),
                    "part_id": str(m.part_id),
                    "transaction_type": m.transaction_type,
                    "quantity": m.quantity,
                    "reason": m.reason or "",
                    "created_at": m.created_at.isoformat(),
                }
                for m in recent_movs
            ],
        }
    }


@router.get("/parts")
def list_parts(
    _actor: AuthenticatedActor = Depends(require_permission("inventory.view")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    rows = session.execute(
        select(Part, InventoryStock)
        .outerjoin(InventoryStock, InventoryStock.part_id == Part.id)
        .order_by(Part.part_number.asc())
    ).all()
    consumed = _consumed_map(session)
    return {"data": [_enriched_part(part, stock, consumed.get(part.id, 0)) for part, stock in rows]}


@router.post("/parts", status_code=status.HTTP_201_CREATED)
def create_part(
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(require_permission("inventory.create")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    if actor.role != "INVENTORY_MANAGER":
        raise HTTPException(status_code=403, detail="Inventory Manager role required.")
    part_number = str(payload.get("part_number") or "").strip().upper()
    name = str(payload.get("name") or "").strip()
    if not part_number or not name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="part_number and name are required.",
        )

    existing = session.scalar(select(Part).where(Part.part_number == part_number))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Part number already exists.",
        )

    initial_qty = max(0, int(payload.get("on_hand_qty") or 0))
    part = Part(
        part_number=part_number,
        name=name,
        description=str(payload.get("description") or "").strip() or None,
        category=str(payload.get("category") or "engine_mechanical"),
        unit_price=Decimal(str(payload.get("unit_price") or 0)),
        compatible_models=list(payload.get("compatible_models") or []),
        reorder_level=int(payload.get("reorder_level") or 5),
        is_active=bool(payload.get("is_active", True)),
    )
    session.add(part)
    session.flush()

    stock = InventoryStock(part_id=part.id, on_hand_qty=initial_qty, reserved_qty=0)
    session.add(stock)

    if initial_qty > 0:
        session.add(
            StockMovement(
                part_id=part.id,
                transaction_type="RECEIPT",
                quantity=initial_qty,
                action_type="RECEIPT",
                reason="Initial stock on part creation",
                actor_user_id=actor.id if actor.account_type == "STAFF" else None,
                created_at=datetime.now(UTC).replace(tzinfo=None),
            )
        )

    session.commit()
    session.refresh(part)
    session.refresh(stock)
    return {"data": _enriched_part(part, stock)}


@router.put("/parts/{part_id}")
def update_part(
    part_id: UUID,
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(require_permission("inventory.update")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    if actor.role != "INVENTORY_MANAGER":
        raise HTTPException(status_code=403, detail="Inventory Manager role required.")
    part = session.get(Part, part_id)
    if part is None:
        raise HTTPException(status_code=404, detail="Part not found.")

    if "part_number" in payload:
        next_sku = str(payload["part_number"] or "").strip().upper()
        if not next_sku:
            raise HTTPException(status_code=400, detail="part_number cannot be empty.")
        dup = session.scalar(
            select(Part).where(Part.part_number == next_sku, Part.id != part_id)
        )
        if dup is not None:
            raise HTTPException(status_code=409, detail="Part number already exists.")
        part.part_number = next_sku

    if "name" in payload:
        next_name = str(payload["name"] or "").strip()
        if not next_name:
            raise HTTPException(status_code=400, detail="name cannot be empty.")
        part.name = next_name
    if "description" in payload:
        part.description = str(payload["description"] or "").strip() or None
    if "category" in payload:
        part.category = str(payload["category"] or "engine_mechanical")
    if "unit_price" in payload:
        part.unit_price = Decimal(str(payload["unit_price"] or 0))
    if "reorder_level" in payload:
        part.reorder_level = max(0, int(payload["reorder_level"] or 0))
    if "compatible_models" in payload:
        part.compatible_models = list(payload["compatible_models"] or [])
    if "is_active" in payload:
        part.is_active = bool(payload["is_active"])

    session.commit()
    session.refresh(part)
    stock = session.scalar(select(InventoryStock).where(InventoryStock.part_id == part.id))
    return {"data": _enriched_part(part, stock, _consumed_map(session).get(part.id, 0))}


@router.get("/availability")
def get_availability(
    model_id: str = "",
    _actor: AuthenticatedActor = Depends(require_permission("inventory.view")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    rows = session.execute(
        select(Part, InventoryStock)
        .outerjoin(InventoryStock, InventoryStock.part_id == Part.id)
        .order_by(Part.part_number.asc())
    ).all()
    items = [_enriched_part(part, stock) for part, stock in rows]
    if model_id:
        items = [
            p
            for p in items
            if not p["compatible_models"] or model_id in p["compatible_models"]
        ]
    return {"data": items}


@router.get("/low-stock")
def list_low_stock(
    _actor: AuthenticatedActor = Depends(require_permission("inventory.view")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    rows = session.execute(
        select(Part, InventoryStock)
        .outerjoin(InventoryStock, InventoryStock.part_id == Part.id)
        .order_by(Part.part_number.asc())
    ).all()
    items = [_enriched_part(part, stock) for part, stock in rows]
    return {"data": [p for p in items if p["is_low_stock"]]}


@router.patch("/parts/{part_id}/stock")
def adjust_part_stock(
    part_id: UUID,
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(require_permission("inventory.adjust_stock")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    if actor.role != "INVENTORY_MANAGER":
        raise HTTPException(status_code=403, detail="Inventory Manager role required.")
    part = session.get(Part, part_id)
    if part is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Part not found.")

    delta = int(payload.get("quantity_delta") or 0)
    if delta == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="quantity_delta must be non-zero.",
        )
    reason = str(payload.get("reason") or "").strip()
    if not reason:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A reason is required for stock receipts and adjustments.",
        )

    stock = session.scalar(
        select(InventoryStock)
        .where(InventoryStock.part_id == part.id)
        .with_for_update()
    )
    if stock is None:
        stock = InventoryStock(part_id=part.id, on_hand_qty=0, reserved_qty=0)
        session.add(stock)
        session.flush()

    next_qty = int(stock.on_hand_qty) + delta
    if next_qty < int(stock.reserved_qty) or next_qty < 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="On-hand stock cannot drop below reserved quantity or zero.",
        )

    stock.on_hand_qty = next_qty
    tx_type = str(payload.get("movement_type") or ("RECEIPT" if delta > 0 else "ADJUSTMENT")).upper()
    if tx_type not in ("RECEIPT", "ADJUSTMENT"):
        tx_type = "RECEIPT" if delta > 0 else "ADJUSTMENT"

    session.add(
        StockMovement(
            part_id=part.id,
            transaction_type=tx_type,
            quantity=delta,
            action_type=tx_type,
            reason=reason,
            actor_user_id=actor.id if actor.account_type == "STAFF" else None,
            created_at=datetime.now(UTC).replace(tzinfo=None),
        )
    )
    session.commit()
    session.refresh(stock)
    return {"data": _enriched_part(part, stock, _consumed_map(session).get(part.id, 0))}


@router.get("/stock-movements")
def list_stock_movements(
    _actor: AuthenticatedActor = Depends(require_permission("inventory.view_movements")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    rows = session.scalars(
        select(StockMovement).order_by(StockMovement.created_at.desc())
    ).all()
    return {
        "data": [
            {
                "id": str(m.id),
                "part_id": str(m.part_id),
                "service_order_id": str(m.service_order_id) if m.service_order_id else None,
                "task_id": str(m.task_id) if m.task_id else None,
                "transaction_type": m.transaction_type,
                "quantity": m.quantity,
                "action_type": m.action_type,
                "reason": m.reason,
                "actor_user_id": str(m.actor_user_id) if m.actor_user_id else None,
                "created_at": m.created_at.isoformat(),
            }
            for m in rows
        ]
    }


@router.get("/parts-requests")
def list_parts_requests(
    actor: AuthenticatedActor = Depends(require_permission("inventory.view")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    query = (
        select(PartsReservation, Part, InventoryStock, User, ServiceOrder, Booking, Vehicle)
        .join(Part, PartsReservation.part_id == Part.id)
        .outerjoin(InventoryStock, InventoryStock.part_id == Part.id)
        .outerjoin(User, PartsReservation.reserved_by_user_id == User.id)
        .outerjoin(ServiceOrder, PartsReservation.service_order_id == ServiceOrder.id)
        .outerjoin(Booking, ServiceOrder.booking_id == Booking.id)
        .outerjoin(Vehicle, Booking.vehicle_id == Vehicle.id)
        .order_by(PartsReservation.created_at.desc())
    )
    if actor.role == "TECHNICIAN":
        query = query.where(PartsReservation.reserved_by_user_id == actor.id)
    rows = session.execute(query).all()
    return {
        "data": [
            {
                "id": str(r.id),
                "part_id": str(r.part_id),
                "part_number": p.part_number,
                "part_name": p.name,
                "available_qty": max(0, (s.on_hand_qty if s else 0) - (s.reserved_qty if s else 0)),
                "service_order_id": str(r.service_order_id),
                "task_id": str(r.task_id) if r.task_id else None,
                "technician_name": u.name if u else "Technician",
                "vehicle_reg": v.registration_number if v else "—",
                "quantity": r.quantity,
                "status": r.status,
                "rejection_reason": r.rejection_reason,
                "created_at": r.created_at.isoformat(),
            }
            for r, p, s, u, _so, _bk, v in rows
        ]
    }


@router.post("/parts-requests", status_code=status.HTTP_201_CREATED)
def create_parts_request(
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(require_permission("inventory.request_parts")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    part_id = UUID(str(payload["part_id"]))
    sr_id = UUID(str(payload["service_order_id"]))
    qty = int(payload.get("quantity") or 1)
    if qty <= 0:
        raise HTTPException(status_code=400, detail="Quantity must be positive.")
    if actor.role == "TECHNICIAN":
        if not payload.get("task_id"):
            raise HTTPException(status_code=400, detail="An assigned task is required.")
        task = session.get(ServiceTask, UUID(str(payload["task_id"])))
        if task is None or task.service_order_id != sr_id:
            raise HTTPException(status_code=404, detail="Task not found for service order.")
        require_assigned_task(session, actor, task)

    req = PartsReservation(
        part_id=part_id,
        service_order_id=sr_id,
        task_id=UUID(str(payload["task_id"])) if payload.get("task_id") else None,
        quantity=qty,
        status="PENDING",
        reserved_by_user_id=actor.id if actor.account_type == "STAFF" else None,
        created_at=datetime.now(UTC).replace(tzinfo=None),
    )
    session.add(req)
    session.commit()
    session.refresh(req)
    return {"data": {"id": str(req.id), "status": req.status, "quantity": req.quantity}}


@router.post("/parts-requests/{req_id}/review")
def review_parts_request(
    req_id: UUID,
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(require_permission("inventory.approve_request")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    if actor.role != "INVENTORY_MANAGER":
        raise HTTPException(status_code=403, detail="Inventory Manager role required.")
    req = session.scalar(
        select(PartsReservation).where(PartsReservation.id == req_id).with_for_update()
    )
    if req is None:
        raise HTTPException(status_code=404, detail="Parts request not found.")
    if req.status != "PENDING":
        raise HTTPException(status_code=409, detail="Parts request already reviewed.")

    now = datetime.now(UTC).replace(tzinfo=None)
    decision = str(payload.get("decision") or "APPROVE").upper()
    if decision == "REJECT":
        reason = str(payload.get("reason") or "").strip()
        if not reason:
            raise HTTPException(status_code=400, detail="Rejection reason is required.")
        req.status = "REJECTED"
        req.rejection_reason = reason
        req.reviewed_by_user_id = actor.id
        req.reviewed_at = now
        session.commit()
        return {"data": {"id": str(req.id), "status": req.status, "rejection_reason": req.rejection_reason}}

    stock = session.scalar(
        select(InventoryStock)
        .where(InventoryStock.part_id == req.part_id)
        .with_for_update()
    )
    if stock is None or (stock.on_hand_qty - stock.reserved_qty) < req.quantity:
        raise HTTPException(status_code=409, detail="Insufficient available stock to approve request.")

    stock.reserved_qty += req.quantity
    req.status = "APPROVED"
    req.reviewed_by_user_id = actor.id
    req.reviewed_at = now
    session.commit()
    return {"data": {"id": str(req.id), "status": req.status}}
