"""Wave 5 Inventory Management API (P4-01 Parts Catalogue, P4-02 Inventory Availability)."""

from datetime import datetime, timezone
from typing import Any, Dict, List
import uuid

from fastapi import APIRouter, Body, HTTPException

from app.api.workshop import WORKSHOP_STATE

router = APIRouter(prefix="/api/inventory", tags=["inventory"])


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _enriched_part(part_id: str) -> Dict[str, Any]:
    part = WORKSHOP_STATE["parts"][part_id]
    stock = WORKSHOP_STATE["stock"].get(part_id, {"on_hand_qty": 0, "reserved_qty": 0})
    on_hand = int(stock.get("on_hand_qty", 0))
    reserved = int(stock.get("reserved_qty", 0))
    available = max(0, on_hand - reserved)
    reorder_level = int(part.get("reorder_level", 5))
    return {
        **part,
        "on_hand_qty": on_hand,
        "reserved_qty": reserved,
        "available_qty": available,
        "is_low_stock": available <= reorder_level,
    }


@router.get("/parts")
def list_parts():
    return {"data": [_enriched_part(pid) for pid in WORKSHOP_STATE["parts"]]}


@router.post("/parts", status_code=201)
def create_part(payload: dict = Body(...)):
    part_number = str(payload.get("part_number") or "").strip().upper()
    name = str(payload.get("name") or "").strip()
    if not part_number or not name:
        raise HTTPException(status_code=400, detail="part_number and name are required.")
    if any(p.get("part_number") == part_number for p in WORKSHOP_STATE["parts"].values()):
        raise HTTPException(status_code=409, detail="Part number already exists.")

    pid = f"part_{uuid.uuid4().hex[:10]}"
    WORKSHOP_STATE["parts"][pid] = {
        "id": pid,
        "part_number": part_number,
        "name": name,
        "unit_price": float(payload.get("unit_price") or 0),
        "compatible_models": list(payload.get("compatible_models") or []),
        "reorder_level": int(payload.get("reorder_level") or 5),
        "is_active": True,
    }
    WORKSHOP_STATE["stock"][pid] = {
        "on_hand_qty": max(0, int(payload.get("on_hand_qty") or 0)),
        "reserved_qty": 0,
    }
    return {"data": _enriched_part(pid)}


@router.get("/availability")
def get_availability(model_id: str = ""):
    items = [_enriched_part(pid) for pid in WORKSHOP_STATE["parts"]]
    if model_id:
        items = [p for p in items if not p.get("compatible_models") or model_id in p["compatible_models"]]
    return {"data": items}


@router.get("/low-stock")
def list_low_stock():
    return {"data": [p for p in (_enriched_part(pid) for pid in WORKSHOP_STATE["parts"]) if p["is_low_stock"]]}


@router.patch("/parts/{part_id}/stock")
def adjust_part_stock(part_id: str, payload: dict = Body(...)):
    if part_id not in WORKSHOP_STATE["parts"]:
        raise HTTPException(status_code=404, detail="Part not found.")
    delta = int(payload.get("quantity_delta") or 0)
    reason = str(payload.get("reason") or "Manual stock adjustment").strip()
    stock = WORKSHOP_STATE["stock"].setdefault(part_id, {"on_hand_qty": 0, "reserved_qty": 0})
    next_qty = int(stock["on_hand_qty"]) + delta
    if next_qty < int(stock["reserved_qty"]):
        raise HTTPException(status_code=409, detail="On-hand stock cannot drop below reserved quantity.")
    stock["on_hand_qty"] = next_qty
    WORKSHOP_STATE["stock_movements"].append(
        {
            "id": f"mov_{uuid.uuid4().hex[:12]}",
            "part_id": part_id,
            "transaction_type": "RECEIPT" if delta > 0 else "ADJUSTMENT",
            "quantity": delta,
            "reason": reason,
            "created_at": _now_iso(),
        }
    )
    return {"data": _enriched_part(part_id)}


@router.get("/stock-movements")
def list_stock_movements():
    return {"data": WORKSHOP_STATE["stock_movements"]}
