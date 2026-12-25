import os
from fastapi.testclient import TestClient

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://postgres:postgres@localhost:5432/metro_ford")

from app.main import app  # noqa: E402


def test_wave3_and_wave4_workshop_routes():
    client = TestClient(app)

    # Check-in General Service booking -> creates 4 checklist items
    ci = client.post(
        "/api/workshop/services/check-in",
        json={"booking_id": "bk_gs_1", "service_type": "GENERAL", "odometer": 32000, "concern": "30k service"},
    )
    assert ci.status_code == 201
    gs_sr = ci.json()["data"]["id"]

    # Duplicate check-in blocked (409)
    assert (
        client.post(
            "/api/workshop/services/check-in",
            json={"booking_id": "bk_gs_1", "service_type": "GENERAL"},
        ).status_code
        == 409
    )

    chk = client.get(f"/api/workshop/services/{gs_sr}/checklist").json()["data"]
    assert len(chk) == 4

    # Assign task -> TASK-000001
    t1 = client.post(
        f"/api/workshop/services/{gs_sr}/assign",
        json={"technician_user_id": "tech_1", "title": "Routine GS", "required_skill": "general_service"},
    )
    assert t1.status_code == 201
    assert t1.json()["data"]["task_code"] == "TASK-000001"
    task1_id = t1.json()["data"]["id"]

    # Checklist gate blocks early submission (400)
    assert (
        client.patch(
            f"/api/workshop/tasks/{task1_id}/status",
            json={"status": "PENDING_APPROVAL", "actor_user_id": "tech_1"},
        ).status_code
        == 400
    )

    for item in chk:
        assert (
            client.patch(
                f"/api/workshop/services/{gs_sr}/checklist/{item['id']}",
                json={"status": "COMPLETED"},
            ).status_code
            == 200
        )

    assert (
        client.patch(
            f"/api/workshop/tasks/{task1_id}/status",
            json={"status": "PENDING_APPROVAL", "actor_user_id": "tech_1", "work_notes": "All checks done"},
        ).status_code
        == 200
    )

    # Self-approval blocked (403); Manager reject -> REWORK_REQUIRED -> approve -> COMPLETED
    assert (
        client.post(
            f"/api/workshop/tasks/{task1_id}/review",
            json={"decision": "APPROVE", "reviewer_user_id": "tech_1"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/workshop/tasks/{task1_id}/review",
            json={"decision": "REJECT", "reviewer_user_id": "mgr_1", "reason": "Re-check belt"},
        ).json()["data"]["status"]
        == "REWORK_REQUIRED"
    )
    assert (
        client.post(
            f"/api/workshop/tasks/{task1_id}/review",
            json={"decision": "APPROVE", "reviewer_user_id": "mgr_1"},
        ).json()["data"]["status"]
        == "COMPLETED"
    )
    assert client.post(f"/api/workshop/services/{gs_sr}/complete").status_code == 200

    # Repair workflow: Check-in, Rich Inspection, AI Repair Analysis, Revised Proposal, Approved Tasks, Parts Reserve & Consume, Scheduling
    ci_rep = client.post(
        "/api/workshop/services/check-in",
        json={"booking_id": "bk_rep_1", "service_type": "REPAIR", "vehicle_model_id": "ecosport", "odometer": 28400, "concern": "Brake squeal"},
    )
    assert ci_rep.status_code == 201
    rep_sr = ci_rep.json()["data"]["id"]

    assert (
        client.post(
            f"/api/workshop/services/{rep_sr}/inspections",
            json={"issueDescription": "Front pads 1.8mm", "repairCategoryId": "brakes", "recommendedPartIds": ["part_brake_pad"]},
        ).status_code
        == 201
    )
    ai_res = client.post(f"/api/workshop/services/{rep_sr}/ai-repair-analysis")
    assert ai_res.status_code == 200
    assert ai_res.json()["data"]["agentName"] == "REPAIR_ANALYSIS_AGENT"

    rev = client.post(
        f"/api/workshop/services/{rep_sr}/repair-plan/revise",
        json={"items": [{"description": "Replace front brake pads", "category": "brakes", "approved": True}], "estimated_days": 1},
    )
    assert rev.status_code == 201 and rev.json()["data"]["revision_no"] == 1

    assert (
        client.post(
            f"/api/workshop/services/{rep_sr}/repair-plan/review",
            json={"decision": "APPROVE", "customer_approved": True},
        ).status_code
        == 200
    )
    ct = client.post(f"/api/workshop/services/{rep_sr}/create-repair-tasks", json={"technician_user_id": "tech_1"})
    assert ct.status_code == 201 and len(ct.json()["data"]["created_tasks"]) == 1
    rep_task_id = ct.json()["data"]["created_tasks"][0]["id"]

    res_part = client.post(
        "/api/workshop/parts/reserve",
        json={"service_order_id": rep_sr, "task_id": rep_task_id, "part_id": "part_brake_pad", "quantity": 2},
    )
    assert res_part.status_code == 201

    c1 = client.post(
        f"/api/workshop/tasks/{rep_task_id}/parts-consume",
        json={"part_id": "part_brake_pad", "quantity": 2, "action_type": "REPLACED", "idempotency_key": "idem-api-1"},
    )
    assert c1.status_code == 200 and c1.json()["data"]["deduplicated"] is False
    c_dup = client.post(
        f"/api/workshop/tasks/{rep_task_id}/parts-consume",
        json={"part_id": "part_brake_pad", "quantity": 2, "action_type": "REPLACED", "idempotency_key": "idem-api-1"},
    )
    assert c_dup.status_code == 200 and c_dup.json()["data"]["deduplicated"] is True

    # Scheduling / workforce re-planning
    for i in range(3):
        client.post(
            f"/api/workshop/services/{rep_sr}/assign",
            json={"technician_user_id": "tech_1", "title": f"Electrical {i}", "required_skill": "electrical"},
        )
    wprop = client.post("/api/workshop/scheduling/workforce-replan")
    assert wprop.status_code == 201 and len(wprop.json()["data"]["changes"]) >= 1
    prop_id = wprop.json()["data"]["id"]
    assert client.post(f"/api/workshop/scheduling/proposals/{prop_id}/review", json={"decision": "APPROVE"}).status_code == 200


def test_wave5_inventory_routes():
    client = TestClient(app)

    parts_res = client.get("/api/inventory/parts")
    assert parts_res.status_code == 200 and len(parts_res.json()["data"]) >= 2

    new_part = client.post(
        "/api/inventory/parts",
        json={"part_number": "FD-AC-999", "name": "Cabin Air Filter", "unit_price": 850.0, "compatible_models": ["ecosport"], "on_hand_qty": 3, "reorder_level": 5},
    )
    assert new_part.status_code == 201
    part_id = new_part.json()["data"]["id"]
    assert new_part.json()["data"]["is_low_stock"] is True

    adj = client.patch(f"/api/inventory/parts/{part_id}/stock", json={"quantity_delta": 10, "reason": "OEM restock"})
    assert adj.status_code == 200 and adj.json()["data"]["available_qty"] == 13 and adj.json()["data"]["is_low_stock"] is False

    movs = client.get("/api/inventory/stock-movements")
    assert movs.status_code == 200 and len(movs.json()["data"]) >= 1
