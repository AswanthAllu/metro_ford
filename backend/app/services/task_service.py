"""Service Task execution, approval, and task-code domain functions."""

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
import uuid


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:16]}"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def format_task_code(sequence_number: int) -> str:
    if sequence_number < 1:
        raise ValueError("Sequence number must be >= 1")
    return f"TASK-{sequence_number:06d}"


def transition_task_status(
    task: Dict[str, Any],
    next_status: str,
    actor_user_id: str,
    actor_permissions: List[str],
    work_notes: Optional[str] = None,
    checklist_items: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    can_override = "workshop.assign" in actor_permissions or "workshop.complete" in actor_permissions
    if not can_override and task.get("technician_user_id") != actor_user_id:
        raise PermissionError("Technicians can only update their own assigned tasks.")

    if next_status == "COMPLETED" and task.get("technician_user_id") == actor_user_id and "workshop.complete" not in actor_permissions:
        raise PermissionError("Technicians cannot approve their own tasks; submit for manager review.")

    if next_status == "PENDING_APPROVAL" and checklist_items:
        incomplete = [
            item["label"]
            for item in checklist_items
            if item.get("is_required", True)
            and (
                item.get("status") == "PENDING"
                or (item.get("status") == "NOT_APPLICABLE" and not str(item.get("na_reason") or "").strip())
            )
        ]
        if incomplete:
            raise ValueError(f"Required checklist items must be completed: {', '.join(incomplete)}")

    updated = dict(task)
    updated["status"] = next_status
    if work_notes is not None:
        updated["work_notes"] = work_notes
    if not updated.get("started_at"):
        updated["started_at"] = _now_iso()
    return updated


def review_submitted_task(
    task: Dict[str, Any],
    decision: str,
    reviewer_user_id: str,
    reason: str = "",
) -> Dict[str, Any]:
    if task.get("technician_user_id") == reviewer_user_id:
        raise PermissionError("Technicians cannot approve or reject their own tasks.")

    target_status = "REWORK_REQUIRED" if decision == "REJECT" else "COMPLETED"
    if target_status == "REWORK_REQUIRED" and not reason.strip():
        raise ValueError("A rejection reason is required when returning a task for rework.")

    updated = dict(task)
    updated["status"] = target_status
    updated["rejection_reason"] = reason.strip() if target_status == "REWORK_REQUIRED" else None
    if target_status == "COMPLETED":
        updated["completed_at"] = _now_iso()
    return updated


def create_approved_repair_tasks(
    service_order_id: str,
    proposal: Dict[str, Any],
    technician_user_id: str,
    starting_seq: int,
) -> List[Dict[str, Any]]:
    if proposal.get("manager_status") != "APPROVED" or proposal.get("customer_status") != "APPROVED":
        raise ValueError("Both Manager and Customer approval are required before creating repair tasks.")

    tasks: List[Dict[str, Any]] = []
    seq = starting_seq
    for item in proposal.get("items") or []:
        if item.get("approved") is False:
            continue
        seq += 1
        tasks.append(
            {
                "id": _new_id("task"),
                "task_code": format_task_code(seq),
                "service_order_id": service_order_id,
                "technician_user_id": technician_user_id,
                "title": str(item.get("description") or "Approved Repair Task"),
                "required_skill": str(item.get("category") or "engine_mechanical"),
                "status": "ASSIGNED",
                "work_notes": "",
                "assigned_at": _now_iso(),
            }
        )
    return tasks
