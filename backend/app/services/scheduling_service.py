"""Technician scheduling suggestions and workforce re-planning domain functions."""

from datetime import datetime, timezone
from typing import Any, Dict, List


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def generate_scheduling_suggestions(
    technicians: List[Dict[str, Any]],
    open_tasks: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    active_techs = [t for t in technicians if t.get("is_active", True)]
    workload: Dict[str, int] = {t["id"]: 0 for t in active_techs}
    for task in open_tasks:
        tid = task.get("technician_user_id")
        if tid in workload:
            workload[tid] += 1

    suggestions: List[Dict[str, Any]] = []
    for task in open_tasks:
        req_skill = task.get("required_skill") or task.get("category")
        eligible = [
            t
            for t in active_techs
            if not t.get("skills") or req_skill in t.get("skills", [])
        ]
        eligible.sort(key=lambda t: workload.get(t["id"], 0))
        if not eligible:
            continue
        best = eligible[0]
        curr_tid = task.get("technician_user_id")
        curr_load = workload.get(curr_tid, 0) if curr_tid else 0
        best_load = workload.get(best["id"], 0)
        if not curr_tid or (best["id"] != curr_tid and curr_load - best_load >= 2):
            suggestions.append(
                {
                    "taskId": task["id"],
                    "taskCode": task.get("task_code"),
                    "currentTechnicianId": curr_tid,
                    "suggestedTechnicianId": best["id"],
                    "suggestedTechnicianName": best.get("name"),
                    "reason": f"Skill match ({req_skill}) and balances workload ({curr_load} -> {best_load})",
                }
            )
    return suggestions


def apply_workforce_proposal(
    proposal: Dict[str, Any],
    tasks_by_id: Dict[str, Dict[str, Any]],
    decision: str,
    reviewer_user_id: str,
) -> Dict[str, Any]:
    if proposal.get("status") != "PENDING_REVIEW":
        raise ValueError("Proposal has already been reviewed.")

    updated_proposal = dict(proposal)
    updated_tasks = {k: dict(v) for k, v in tasks_by_id.items()}

    if decision == "APPROVE":
        for ch in proposal.get("changes") or []:
            task = updated_tasks.get(ch["taskId"])
            if not task or task.get("status") == "COMPLETED":
                raise ValueError(f"Stale proposal: task {ch['taskId']} is completed or missing.")
            task["technician_user_id"] = ch["suggestedTechnicianId"]
        updated_proposal["status"] = "APPROVED"
    else:
        updated_proposal["status"] = "REJECTED"

    updated_proposal["reviewed_by_user_id"] = reviewer_user_id
    updated_proposal["reviewed_at"] = _now_iso()
    return {"proposal": updated_proposal, "tasks": updated_tasks}
