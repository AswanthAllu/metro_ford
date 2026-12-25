"""Inventory reservation and idempotent parts consumption domain functions."""

from datetime import datetime, timezone
from typing import Any, Dict, Optional
import uuid


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:16]}"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def reserve_part_for_repair(
    part: Dict[str, Any],
    stock_row: Dict[str, Any],
    vehicle_model_id: str,
    service_order_id: str,
    task_id: str,
    quantity: int,
    actor_user_id: str,
) -> Dict[str, Any]:
    if quantity <= 0:
        raise ValueError("Reservation quantity must be positive.")

    compat_models = list(part.get("compatible_models") or [])
    if compat_models and vehicle_model_id not in compat_models:
        raise ValueError("Part is not compatible with the vehicle model.")

    on_hand = int(stock_row.get("on_hand_qty", 0))
    reserved = int(stock_row.get("reserved_qty", 0))
    available = on_hand - reserved
    if available < quantity:
        return {
            "reserved": False,
            "task_status": "WAITING_FOR_PARTS",
            "reason": f"Insufficient available stock ({available} available, {quantity} requested).",
        }

    updated_stock = dict(stock_row)
    updated_stock["reserved_qty"] = reserved + quantity
    reservation = {
        "id": _new_id("pres"),
        "service_order_id": service_order_id,
        "task_id": task_id,
        "part_id": part["id"],
        "quantity": quantity,
        "status": "RESERVED",
        "reserved_by": actor_user_id,
        "created_at": _now_iso(),
    }
    return {"reserved": True, "stock": updated_stock, "reservation": reservation}


def consume_parts_for_task(
    stock_row: Dict[str, Any],
    task: Dict[str, Any],
    part_id: str,
    quantity: int,
    action_type: str,
    actor_user_id: str,
    existing_idempotency_keys: set[str],
    idempotency_key: Optional[str] = None,
) -> Dict[str, Any]:
    if quantity <= 0:
        raise ValueError("Consumed quantity must be positive.")

    if idempotency_key and idempotency_key in existing_idempotency_keys:
        return {"deduplicated": True, "stock": dict(stock_row), "movement": None}

    updated_stock = dict(stock_row)
    movement = None

    if action_type == "REPLACED":
        on_hand = int(updated_stock.get("on_hand_qty", 0))
        if on_hand < quantity:
            raise ValueError("Insufficient physical stock for parts consumption.")
        reserved = int(updated_stock.get("reserved_qty", 0))
        release_qty = min(quantity, reserved)
        updated_stock["on_hand_qty"] = on_hand - quantity
        updated_stock["reserved_qty"] = reserved - release_qty
        movement = {
            "id": _new_id("mov"),
            "part_id": part_id,
            "task_id": task["id"],
            "service_order_id": task.get("service_order_id"),
            "transaction_type": "SERVICE_DEDUCTION",
            "quantity": -quantity,
            "created_by": actor_user_id,
            "idempotency_key": idempotency_key,
            "created_at": _now_iso(),
        }

    if idempotency_key:
        existing_idempotency_keys.add(idempotency_key)

    return {"deduplicated": False, "stock": updated_stock, "movement": movement}
