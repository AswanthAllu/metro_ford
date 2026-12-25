"""Inspection, AI repair analysis, and repair proposal domain functions."""

from datetime import datetime, timezone
from typing import Any, Dict, List
import uuid


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:16]}"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def build_additional_repair_discovery(
    service_order_id: str,
    reported_by_user_id: str,
    title: str,
    description: str,
    estimated_cost: float = 0.0,
) -> Dict[str, Any]:
    if not title.strip() or not description.strip():
        raise ValueError("Title and description of the additional issue are required.")
    return {
        "id": _new_id("ard"),
        "service_order_id": service_order_id,
        "reported_by_user_id": reported_by_user_id,
        "title": title.strip(),
        "description": description.strip(),
        "estimated_cost": float(estimated_cost),
        "status": "PENDING_MANAGER",
        "created_at": _now_iso(),
    }


def build_inspection_record(
    service_order_id: str,
    technician_user_id: str,
    payload: Dict[str, Any],
) -> Dict[str, Any]:
    return {
        "id": _new_id("insp"),
        "service_order_id": service_order_id,
        "technician_user_id": technician_user_id,
        "customer_reported_problem": str(payload.get("customerReportedProblem") or ""),
        "observed_symptoms": list(payload.get("observedSymptoms") or []),
        "physical_findings": str(payload.get("issueDescription") or payload.get("physicalFindings") or ""),
        "occurrence_conditions": str(payload.get("occurrenceConditions") or ""),
        "diagnostic_observations": str(payload.get("diagnosticObservations") or ""),
        "confirmed_observations": list(payload.get("confirmedObservations") or []),
        "suspected_faults": list(payload.get("suspectedFaults") or []),
        "attachments": list(payload.get("attachments") or []),
        "repair_category_id": str(payload.get("repairCategoryId") or "engine_mechanical"),
        "estimated_days": int(payload.get("estimatedDays") or 1),
        "recommended_part_ids": list(payload.get("recommendedPartIds") or []),
        "recorded_at": _now_iso(),
    }


def build_ai_repair_recommendation(
    inspection: Dict[str, Any],
    vehicle_label: str,
    parts_catalogue: Dict[str, Dict[str, Any]],
    labour_rate_per_hour: float = 900.0,
) -> Dict[str, Any]:
    part_ids: List[str] = list(inspection.get("recommended_part_ids") or [])
    parts_total = sum(float(parts_catalogue[pid]["unit_price"]) for pid in part_ids if pid in parts_catalogue)
    est_hours = max(1, int(inspection.get("estimated_days") or 1) * 2)
    labour_total = float(est_hours) * labour_rate_per_hour

    confirmed = list(inspection.get("confirmed_observations") or [])
    if not confirmed and inspection.get("physical_findings"):
        confirmed = [inspection["physical_findings"]]

    return {
        "proposalId": _new_id("rplan"),
        "agentName": "REPAIR_ANALYSIS_AGENT",
        "vehicleLabel": vehicle_label,
        "confirmedObservations": confirmed,
        "suspectedFaults": list(inspection.get("suspected_faults") or []),
        "possibleCauses": ["Component wear or calibration drift based on inspection findings"],
        "missingDiagnosticInfo": [] if inspection.get("diagnostic_observations") else ["Diagnostic scan values not recorded"],
        "recommendedFurtherChecks": ["Verify torque specs and perform post-repair road test"],
        "proposedRepairActions": [
            {
                "description": inspection.get("physical_findings") or "Inspect and repair reported system",
                "requiredSkills": [inspection.get("repair_category_id") or "engine_mechanical"],
                "suggestedPartIds": part_ids,
                "estimatedDurationHours": est_hours,
            }
        ],
        "estimatedCost": {
            "partsTotal": parts_total,
            "labourTotal": labour_total,
            "estimatedTotal": parts_total + labour_total,
            "pricingSource": "BACKEND_CATALOGUE",
        },
        "proposalStatus": "MANAGER_REVIEW",
    }


def create_revised_repair_proposal(
    service_order_id: str,
    existing_proposals: List[Dict[str, Any]],
    proposed_items: List[Dict[str, Any]],
    estimated_days: int,
    manager_user_id: str,
    notes: str = "",
) -> Dict[str, Any]:
    max_rev = max((int(p.get("revision_no", 0)) for p in existing_proposals), default=0)
    next_rev = max_rev + 1
    return {
        "id": _new_id("rplan"),
        "service_order_id": service_order_id,
        "revision_no": next_rev,
        "items": proposed_items,
        "estimated_days": max(1, int(estimated_days)),
        "manager_status": "PENDING_APPROVAL",
        "customer_status": "PENDING",
        "manager_user_id": manager_user_id,
        "notes": notes or f"Revised proposal rev #{next_rev}",
        "created_at": _now_iso(),
    }
