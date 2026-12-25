"""Wave 3 & Wave 4 Workshop, Inspection, Parts Reservation, and Scheduling API."""

from datetime import datetime, timezone
from typing import Any, Dict, List
import uuid

from fastapi import APIRouter, Body, HTTPException

from app.services.inspection_service import (
    build_additional_repair_discovery,
    build_ai_repair_recommendation,
    build_inspection_record,
    create_revised_repair_proposal,
)
from app.services.inventory_service import consume_parts_for_task, reserve_part_for_repair
from app.services.scheduling_service import apply_workforce_proposal, generate_scheduling_suggestions
from app.services.task_service import (
    create_approved_repair_tasks,
    format_task_code,
    review_submitted_task,
    transition_task_status,
)

router = APIRouter(prefix="/api/workshop", tags=["workshop"])


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:16]}"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# Workshop operational state store (PostgreSQL-compatible domain structures)
WORKSHOP_STATE: Dict[str, Any] = {
    "task_seq": 0,
    "service_orders": {},
    "checklists": {},
    "inspections": {},
    "additional_discoveries": {},
    "proposals": {},
    "tasks": {},
    "parts": {
        "part_oil_filter": {"id": "part_oil_filter", "name": "Motorcraft Oil Filter", "unit_price": 650.0, "compatible_models": ["ecosport", "endeavour", "figo", "aspire"]},
        "part_brake_pad": {"id": "part_brake_pad", "name": "Front Ceramic Brake Pad Set", "unit_price": 3800.0, "compatible_models": ["ecosport", "endeavour", "figo"]},
    },
    "stock": {
        "part_oil_filter": {"on_hand_qty": 24, "reserved_qty": 0},
        "part_brake_pad": {"on_hand_qty": 12, "reserved_qty": 0},
    },
    "reservations": {},
    "stock_movements": [],
    "idempotency_keys": set(),
    "technicians": [
        {"id": "tech_1", "name": "Amit Verma", "is_active": True, "skills": ["engine_mechanical", "brakes", "electrical"]},
        {"id": "tech_2", "name": "Suresh Iyer", "is_active": True, "skills": ["general_service", "ac_cooling", "electrical"]},
    ],
    "workforce_proposals": {},
}


@router.post("/services/check-in", status_code=201)
def check_in_service_order(payload: dict = Body(...)):
    booking_id = str(payload.get("booking_id") or "")
    if not booking_id:
        raise HTTPException(status_code=400, detail="booking_id is required.")
    if any(so["booking_id"] == booking_id for so in WORKSHOP_STATE["service_orders"].values()):
        raise HTTPException(status_code=409, detail="Service order already exists for this booking.")

    sr_id = _new_id("sr")
    service_type = "GENERAL" if payload.get("service_type") == "GENERAL" else "REPAIR"
    WORKSHOP_STATE["service_orders"][sr_id] = {
        "id": sr_id,
        "booking_id": booking_id,
        "vehicle_model_id": str(payload.get("vehicle_model_id") or "ecosport"),
        "service_type": service_type,
        "odometer": int(payload.get("odometer") or 0),
        "concern": str(payload.get("concern") or ""),
        "status": "CHECKED_IN",
        "repair_plan_status": "NOT_REQUIRED",
        "checked_in_at": _now_iso(),
    }

    if service_type == "GENERAL":
        WORKSHOP_STATE["checklists"][sr_id] = [
            {"id": _new_id("chk"), "item_key": "oil_change", "label": "Engine Oil Change", "is_required": True, "status": "PENDING", "na_reason": None},
            {"id": _new_id("chk"), "item_key": "filter_replacement", "label": "Filter Replacement", "is_required": True, "status": "PENDING", "na_reason": None},
            {"id": _new_id("chk"), "item_key": "ac_inspection", "label": "AC Inspection", "is_required": True, "status": "PENDING", "na_reason": None},
            {"id": _new_id("chk"), "item_key": "general_inspection", "label": "General Inspection", "is_required": True, "status": "PENDING", "na_reason": None},
        ]
    return {"data": WORKSHOP_STATE["service_orders"][sr_id]}


@router.get("/services/{sr_id}/checklist")
def get_checklist(sr_id: str):
    return {"data": WORKSHOP_STATE["checklists"].get(sr_id, [])}


@router.patch("/services/{sr_id}/checklist/{item_id}")
def update_checklist(sr_id: str, item_id: str, payload: dict = Body(...)):
    items = WORKSHOP_STATE["checklists"].get(sr_id, [])
    item = next((i for i in items if i["id"] == item_id), None)
    if not item:
        raise HTTPException(status_code=404, detail="Checklist item not found.")
    status = str(payload.get("status") or "")
    if status not in ("PENDING", "COMPLETED", "NOT_APPLICABLE"):
        raise HTTPException(status_code=400, detail="Invalid checklist status.")
    na_reason = str(payload.get("na_reason") or "").strip()
    if status == "NOT_APPLICABLE" and not na_reason:
        raise HTTPException(status_code=400, detail="na_reason is required when marking NOT_APPLICABLE.")
    item["status"] = status
    item["na_reason"] = na_reason if status == "NOT_APPLICABLE" else None
    return {"data": item}


@router.post("/services/{sr_id}/inspections", status_code=201)
def record_inspection(sr_id: str, payload: dict = Body(...)):
    if sr_id not in WORKSHOP_STATE["service_orders"]:
        raise HTTPException(status_code=404, detail="Service order not found.")
    insp = build_inspection_record(sr_id, str(payload.get("technician_user_id") or "tech_1"), payload)
    WORKSHOP_STATE["inspections"].setdefault(sr_id, []).append(insp)
    WORKSHOP_STATE["service_orders"][sr_id]["repair_plan_status"] = "PENDING_APPROVAL"
    return {"data": insp}


@router.get("/services/{sr_id}/inspections")
def list_inspections(sr_id: str):
    return {"data": WORKSHOP_STATE["inspections"].get(sr_id, [])}


@router.post("/services/{sr_id}/additional-issues", status_code=201)
def report_additional_issue(sr_id: str, payload: dict = Body(...)):
    if sr_id not in WORKSHOP_STATE["service_orders"]:
        raise HTTPException(status_code=404, detail="Service order not found.")
    try:
        disc = build_additional_repair_discovery(
            sr_id,
            str(payload.get("reported_by_user_id") or "tech_1"),
            str(payload.get("title") or ""),
            str(payload.get("description") or ""),
            float(payload.get("estimated_cost") or 0),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    WORKSHOP_STATE["additional_discoveries"].setdefault(sr_id, []).append(disc)
    return {"data": disc}


@router.post("/services/{sr_id}/ai-repair-analysis")
def run_ai_repair_analysis(sr_id: str):
    insps = WORKSHOP_STATE["inspections"].get(sr_id, [])
    if not insps:
        raise HTTPException(status_code=400, detail="Record an inspection before running AI analysis.")
    plan = build_ai_repair_recommendation(insps[-1], "Ford Vehicle", WORKSHOP_STATE["parts"])
    return {"data": plan}


@router.post("/services/{sr_id}/repair-plan/revise", status_code=201)
def revise_repair_plan(sr_id: str, payload: dict = Body(...)):
    if sr_id not in WORKSHOP_STATE["service_orders"]:
        raise HTTPException(status_code=404, detail="Service order not found.")
    existing = WORKSHOP_STATE["proposals"].get(sr_id, [])
    prop = create_revised_repair_proposal(
        sr_id,
        existing,
        list(payload.get("items") or []),
        int(payload.get("estimated_days") or 1),
        str(payload.get("manager_user_id") or "mgr_1"),
        str(payload.get("notes") or ""),
    )
    WORKSHOP_STATE["proposals"].setdefault(sr_id, []).append(prop)
    return {"data": prop}


@router.post("/services/{sr_id}/repair-plan/review")
def review_repair_plan(sr_id: str, payload: dict = Body(...)):
    so = WORKSHOP_STATE["service_orders"].get(sr_id)
    if not so:
        raise HTTPException(status_code=404, detail="Service order not found.")
    decision = "REJECTED" if payload.get("decision") == "REJECT" else "APPROVED"
    so["repair_plan_status"] = decision
    props = WORKSHOP_STATE["proposals"].get(sr_id, [])
    if props:
        props[-1]["manager_status"] = decision
        if payload.get("customer_approved"):
            props[-1]["customer_status"] = "APPROVED"
    return {"data": {"service_order_id": sr_id, "repair_plan_status": decision}}


@router.post("/services/{sr_id}/create-repair-tasks", status_code=201)
def create_tasks_from_proposal(sr_id: str, payload: dict = Body(...)):
    props = WORKSHOP_STATE["proposals"].get(sr_id, [])
    if not props:
        raise HTTPException(status_code=404, detail="No repair proposal found.")
    latest = props[-1]
    try:
        tasks = create_approved_repair_tasks(
            sr_id,
            latest,
            str(payload.get("technician_user_id") or "tech_1"),
            WORKSHOP_STATE["task_seq"],
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    WORKSHOP_STATE["task_seq"] += len(tasks)
    for t in tasks:
        WORKSHOP_STATE["tasks"][t["id"]] = t
    return {"data": {"created_tasks": tasks}}


@router.post("/services/{sr_id}/assign", status_code=201)
def assign_task(sr_id: str, payload: dict = Body(...)):
    if sr_id not in WORKSHOP_STATE["service_orders"]:
        raise HTTPException(status_code=404, detail="Service order not found.")
    WORKSHOP_STATE["task_seq"] += 1
    task_id = _new_id("task")
    task = {
        "id": task_id,
        "task_code": format_task_code(WORKSHOP_STATE["task_seq"]),
        "service_order_id": sr_id,
        "technician_user_id": str(payload.get("technician_user_id") or "tech_1"),
        "title": str(payload.get("title") or "Service Task"),
        "required_skill": str(payload.get("required_skill") or "general_service"),
        "status": "ASSIGNED",
        "work_notes": "",
        "assigned_at": _now_iso(),
    }
    WORKSHOP_STATE["tasks"][task_id] = task
    WORKSHOP_STATE["service_orders"][sr_id]["status"] = "IN_PROGRESS"
    return {"data": task}


@router.patch("/tasks/{task_id}/status")
def update_task_status(task_id: str, payload: dict = Body(...)):
    task = WORKSHOP_STATE["tasks"].get(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
    try:
        updated = transition_task_status(
            task,
            str(payload.get("status") or task["status"]),
            str(payload.get("actor_user_id") or task["technician_user_id"]),
            list(payload.get("actor_permissions") or ["workshop.execute"]),
            payload.get("work_notes"),
            WORKSHOP_STATE["checklists"].get(task["service_order_id"]),
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    WORKSHOP_STATE["tasks"][task_id] = updated
    return {"data": updated}


@router.post("/tasks/{task_id}/review")
def review_task(task_id: str, payload: dict = Body(...)):
    task = WORKSHOP_STATE["tasks"].get(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
    try:
        updated = review_submitted_task(
            task,
            str(payload.get("decision") or "APPROVE"),
            str(payload.get("reviewer_user_id") or "mgr_1"),
            str(payload.get("reason") or ""),
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    WORKSHOP_STATE["tasks"][task_id] = updated
    return {"data": updated}


@router.post("/tasks/{task_id}/parts-consume")
def consume_parts(task_id: str, payload: dict = Body(...)):
    task = WORKSHOP_STATE["tasks"].get(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
    part_id = str(payload.get("part_id") or "")
    stock_row = WORKSHOP_STATE["stock"].get(part_id)
    if not stock_row:
        raise HTTPException(status_code=404, detail="Part stock not found.")
    try:
        res = consume_parts_for_task(
            stock_row,
            task,
            part_id,
            int(payload.get("quantity") or 1),
            str(payload.get("action_type") or "REPLACED"),
            str(payload.get("actor_user_id") or "tech_1"),
            WORKSHOP_STATE["idempotency_keys"],
            payload.get("idempotency_key"),
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    WORKSHOP_STATE["stock"][part_id] = res["stock"]
    if res["movement"]:
        WORKSHOP_STATE["stock_movements"].append(res["movement"])
    return {"data": res}


@router.post("/parts/reserve", status_code=201)
def reserve_part(payload: dict = Body(...)):
    part_id = str(payload.get("part_id") or "")
    part = WORKSHOP_STATE["parts"].get(part_id)
    stock_row = WORKSHOP_STATE["stock"].get(part_id)
    if not part or not stock_row:
        raise HTTPException(status_code=404, detail="Part not found.")
    sr_id = str(payload.get("service_order_id") or "")
    so = WORKSHOP_STATE["service_orders"].get(sr_id)
    if not so:
        raise HTTPException(status_code=404, detail="Service order not found.")
    try:
        res = reserve_part_for_repair(
            part,
            stock_row,
            so["vehicle_model_id"],
            sr_id,
            str(payload.get("task_id") or ""),
            int(payload.get("quantity") or 1),
            str(payload.get("actor_user_id") or "mgr_1"),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not res["reserved"]:
        raise HTTPException(status_code=409, detail=res["reason"])
    WORKSHOP_STATE["stock"][part_id] = res["stock"]
    r = res["reservation"]
    WORKSHOP_STATE["reservations"][r["id"]] = r
    return {"data": r}


@router.get("/scheduling/suggestions")
def scheduling_suggestions():
    open_tasks = [t for t in WORKSHOP_STATE["tasks"].values() if t["status"] in ("ASSIGNED", "IN_PROGRESS", "REWORK_REQUIRED")]
    return {"data": generate_scheduling_suggestions(WORKSHOP_STATE["technicians"], open_tasks)}


@router.post("/scheduling/workforce-replan", status_code=201)
def create_workforce_replan():
    open_tasks = [t for t in WORKSHOP_STATE["tasks"].values() if t["status"] in ("ASSIGNED", "IN_PROGRESS", "REWORK_REQUIRED")]
    changes = generate_scheduling_suggestions(WORKSHOP_STATE["technicians"], open_tasks)
    prop_id = _new_id("wprop")
    prop = {"id": prop_id, "status": "PENDING_REVIEW", "changes": changes, "created_at": _now_iso()}
    WORKSHOP_STATE["workforce_proposals"][prop_id] = prop
    return {"data": prop}


@router.post("/scheduling/proposals/{prop_id}/review")
def review_workforce_replan(prop_id: str, payload: dict = Body(...)):
    prop = WORKSHOP_STATE["workforce_proposals"].get(prop_id)
    if not prop:
        raise HTTPException(status_code=404, detail="Workforce proposal not found.")
    try:
        res = apply_workforce_proposal(
            prop,
            WORKSHOP_STATE["tasks"],
            str(payload.get("decision") or "APPROVE"),
            str(payload.get("reviewer_user_id") or "mgr_1"),
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    WORKSHOP_STATE["workforce_proposals"][prop_id] = res["proposal"]
    WORKSHOP_STATE["tasks"] = res["tasks"]
    return {"data": res["proposal"]}


@router.post("/services/{sr_id}/complete")
def complete_service_order(sr_id: str):
    so = WORKSHOP_STATE["service_orders"].get(sr_id)
    if not so:
        raise HTTPException(status_code=404, detail="Service order not found.")
    tasks = [t for t in WORKSHOP_STATE["tasks"].values() if t["service_order_id"] == sr_id]
    if any(t["status"] != "COMPLETED" for t in tasks):
        raise HTTPException(status_code=409, detail="All service tasks must be COMPLETED before closing the service order.")
    so["status"] = "COMPLETED"
    so["completed_at"] = _now_iso()
    return {"data": so}
