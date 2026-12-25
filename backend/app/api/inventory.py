"""PostgreSQL-backed Inventory Management API with RBAC."""

from datetime import UTC, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.permissions import AuthenticatedActor, require_permission
from app.db.models import InventoryStock, Part, StockMovement
from app.db.session import get_session

router = APIRouter(prefix="/api/inventory", tags=["inventory"])


def _enriched_part(part: Part, stock: InventoryStock | None) -> dict[str, Any]:
    on_hand = int(stock.on_hand_qty) if stock else 0
    reserved = int(stock.reserved_qty) if stock else 0
    available = max(0, on_hand - reserved)
    reorder_level = int(part.reorder_level or 5)
    return {
        "id": str(part.id),
        "part_number": part.part_number,
        "name": part.name,
        "category": part.category or "engine_mechanical",
        "unit_price": float(part.unit_price),
        "compatible_models": list(part.compatible_models or []),
        "reorder_level": reorder_level,
        "on_hand_qty": on_hand,
        "reserved_qty": reserved,
        "available_qty": available,
        "is_low_stock": available <= reorder_level,
        "is_active": True,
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
    return {"data": [_enriched_part(part, stock) for part, stock in rows]}


@router.post("/parts", status_code=status.HTTP_201_CREATED)
def create_part(
    payload: dict[str, Any] = Body(...),
    actor: AuthenticatedActor = Depends(require_permission("inventory.create")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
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
        category=str(payload.get("category") or "engine_mechanical"),
        unit_price=Decimal(str(payload.get("unit_price") or 0)),
        compatible_models=list(payload.get("compatible_models") or []),
        reorder_level=int(payload.get("reorder_level") or 5),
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
    part = session.get(Part, part_id)
    if part is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Part not found.")

    delta = int(payload.get("quantity_delta") or 0)
    if delta == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="quantity_delta must be non-zero.",
        )
    reason = str(payload.get("reason") or "Manual stock adjustment").strip()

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
    session.add(
        StockMovement(
            part_id=part.id,
            transaction_type="RECEIPT" if delta > 0 else "ADJUSTMENT",
            quantity=delta,
            action_type="ADJUSTMENT",
            reason=reason,
            actor_user_id=actor.id if actor.account_type == "STAFF" else None,
            created_at=datetime.now(UTC).replace(tzinfo=None),
        )
    )
    session.commit()
    session.refresh(stock)
    return {"data": _enriched_part(part, stock)}


@router.get("/stock-movements")
def list_stock_movements(
    _actor: AuthenticatedActor = Depends(require_permission("inventory.view")),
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
