import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.inspection_service import (
    build_additional_repair_discovery,
    build_ai_repair_recommendation,
    build_inspection_record,
    create_revised_repair_proposal,
)
from app.services.inventory_service import (
    consume_parts_for_task,
    reserve_part_for_repair,
)
from app.services.scheduling_service import (
    apply_workforce_proposal,
    generate_scheduling_suggestions,
)
from app.services.task_service import (
    create_approved_repair_tasks,
    format_task_code,
    review_submitted_task,
    transition_task_status,
)


def test_health_reports_postgresql():
    client = TestClient(app)
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["databaseEngine"] == "postgresql"


def test_task_and_inspection_services():
    assert format_task_code(1) == "TASK-000001"
    assert format_task_code(42) == "TASK-000042"

    task = {"id": "t1", "task_code": "TASK-000001", "service_order_id": "sr1", "technician_user_id": "tech1", "status": "ASSIGNED", "work_notes": ""}
    checklist = [{"label": "Oil Change", "is_required": True, "status": "PENDING", "na_reason": None}]

    with pytest.raises(ValueError):
        transition_task_status(task, "PENDING_APPROVAL", "tech1", ["workshop.execute"], checklist_items=checklist)

    checklist[0]["status"] = "COMPLETED"
    submitted = transition_task_status(task, "PENDING_APPROVAL", "tech1", ["workshop.execute"], work_notes="Done", checklist_items=checklist)
    assert submitted["status"] == "PENDING_APPROVAL"

    with pytest.raises(PermissionError):
        review_submitted_task(submitted, "APPROVE", "tech1")

    rework = review_submitted_task(submitted, "REJECT", "mgr1", reason="Re-check torque")
    assert rework["status"] == "REWORK_REQUIRED"
    closed = review_submitted_task(submitted, "APPROVE", "mgr1")
    assert closed["status"] == "COMPLETED"

    disc = build_additional_repair_discovery("sr1", "tech1", "Worn belt", "Cracks visible", 2200.0)
    assert disc["status"] == "PENDING_MANAGER"

    insp = build_inspection_record(
        "sr1",
        "tech1",
        {
            "customerReportedProblem": "Brake squeal",
            "issueDescription": "Front pads worn to 1.8mm",
            "repairCategoryId": "brakes",
            "estimatedDays": 1,
            "recommendedPartIds": ["part_brake_pad"],
        },
    )
    ai_plan = build_ai_repair_recommendation(insp, "Ford EcoSport", {"part_brake_pad": {"unit_price": 3800.0}})
    assert ai_plan["agentName"] == "REPAIR_ANALYSIS_AGENT"
    assert ai_plan["estimatedCost"]["partsTotal"] == 3800.0


def test_inventory_proposal_and_scheduling_services():
    rev1 = create_revised_repair_proposal("sr1", [], [{"description": "Pads", "approved": True}], 1, "mgr1")
    rev2 = create_revised_repair_proposal("sr1", [rev1], [{"description": "Pads + Rotors", "approved": True}], 2, "mgr1")
    assert rev2["revision_no"] == 2

    with pytest.raises(ValueError):
        create_approved_repair_tasks("sr1", rev2, "tech1", 0)

    rev2["manager_status"] = "APPROVED"
    rev2["customer_status"] = "APPROVED"
    rev2["items"].append({"description": "Optional Wiper", "approved": False})
    tasks = create_approved_repair_tasks("sr1", rev2, "tech1", 0)
    assert len(tasks) == 1 and tasks[0]["task_code"] == "TASK-000001"

    part = {"id": "part_brake_pad", "compatible_models": ["ecosport"]}
    stock = {"on_hand_qty": 5, "reserved_qty": 3}
    ok_res = reserve_part_for_repair(part, stock, "ecosport", "sr1", tasks[0]["id"], 2, "mgr1")
    assert ok_res["reserved"] is True
    assert reserve_part_for_repair(part, ok_res["stock"], "ecosport", "sr1", tasks[0]["id"], 1, "mgr1")["task_status"] == "WAITING_FOR_PARTS"

    keys: set[str] = set()
    c1 = consume_parts_for_task({"on_hand_qty": 10, "reserved_qty": 2}, tasks[0], "part_brake_pad", 2, "REPLACED", "tech1", keys, "idem-1")
    assert c1["stock"]["on_hand_qty"] == 8 and c1["stock"]["reserved_qty"] == 0
    assert consume_parts_for_task(c1["stock"], tasks[0], "part_brake_pad", 2, "REPLACED", "tech1", keys, "idem-1")["deduplicated"] is True

    techs = [
        {"id": "tech1", "name": "Amit", "is_active": True, "skills": ["electrical"]},
        {"id": "tech2", "name": "Suresh", "is_active": True, "skills": ["electrical"]},
    ]
    open_tasks = [
        {"id": "t1", "task_code": "TASK-000001", "technician_user_id": "tech1", "required_skill": "electrical", "status": "ASSIGNED"},
        {"id": "t2", "task_code": "TASK-000002", "technician_user_id": "tech1", "required_skill": "electrical", "status": "ASSIGNED"},
        {"id": "t3", "task_code": "TASK-000003", "technician_user_id": "tech1", "required_skill": "electrical", "status": "ASSIGNED"},
    ]
    suggestions = generate_scheduling_suggestions(techs, open_tasks)
    assert len(suggestions) >= 1 and suggestions[0]["suggestedTechnicianId"] == "tech2"

    applied = apply_workforce_proposal({"id": "wp1", "status": "PENDING_REVIEW", "changes": suggestions[:1]}, {t["id"]: t for t in open_tasks}, "APPROVE", "mgr1")
    assert applied["proposal"]["status"] == "APPROVED"
    assert applied["tasks"][suggestions[0]["taskId"]]["technician_user_id"] == "tech2"
