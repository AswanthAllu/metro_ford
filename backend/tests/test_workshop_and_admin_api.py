import os
from datetime import datetime
from fastapi.testclient import TestClient
from sqlalchemy import select

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://postgres:postgres@localhost:5432/metro_ford")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key-for-mvp-unification-32-chars")

from app.api.customers import get_current_customer  # noqa: E402
from app.db.models import Booking, Customer, ServiceChecklist, ServiceOrder, ServiceTask, User  # noqa: E402
from app.db.session import get_session  # noqa: E402
from app.main import app  # noqa: E402
from app.seed.seed_data import seed_database  # noqa: E402
from app.services.auth import rate_limiter  # noqa: E402
from tests.test_mvp_unification import _make_sqlite_session  # noqa: E402


def test_wave3_and_wave4_workshop_routes():
    session = _make_sqlite_session()
    seed_database(session)
    app.dependency_overrides[get_session] = lambda: session
    client = TestClient(app)

    try:
        sm_login = client.post(
            "/api/auth/login",
            json={"identifier": "manager@metroford.com", "password": "Ford@2026!"},
        )
        assert sm_login.status_code == 200
        sm_headers = {"Authorization": f"Bearer {sm_login.json()['access_token']}"}

        tech_login = client.post(
            "/api/auth/login",
            json={"identifier": "amit.gs@metroford.com", "password": "Ford@2026!"},
        )
        assert tech_login.status_code == 200
        tech_headers = {"Authorization": f"Bearer {tech_login.json()['access_token']}"}
        tech_user = session.scalar(select(User).where(User.email == "amit.gs@metroford.com"))
        repair_user = session.scalar(select(User).where(User.email == "vikram.rep@metroford.com"))

        booking = session.scalar(select(Booking).where(Booking.booking_number == "BK-1003"))
        assert booking is not None

        # Check-in General Service booking -> creates 4 checklist items
        ci = client.post(
            "/api/workshop/services/check-in",
            headers=sm_headers,
            json={"booking_id": str(booking.id), "service_type": "GENERAL", "odometer": 32000, "concern": "30k service"},
        )
        assert ci.status_code == 201
        gs_sr = ci.json()["data"]["id"]

        assert client.post(
            f"/api/workshop/services/{gs_sr}/complete",
            headers=sm_headers,
            json={},
        ).status_code == 409

        # Duplicate check-in blocked (409)
        assert (
            client.post(
                "/api/workshop/services/check-in",
                headers=sm_headers,
                json={"booking_id": str(booking.id), "service_type": "GENERAL"},
            ).status_code
            == 409
        )

        chk = client.get(f"/api/workshop/services/{gs_sr}/checklist", headers=sm_headers).json()["data"]
        assert len(chk) == 4

        assert client.post(
            f"/api/workshop/services/{gs_sr}/assign",
            headers=sm_headers,
            json={"technician_user_id": str(repair_user.id), "title": "Wrong skill group"},
        ).status_code == 403

        # Assign task to technician
        t1 = client.post(
            f"/api/workshop/services/{gs_sr}/assign",
            headers=sm_headers,
            json={"technician_user_id": str(tech_user.id), "title": "Routine GS", "required_skill": "general_service"},
        )
        assert t1.status_code == 201
        task1_id = t1.json()["data"]["id"]

        assert client.post(
            f"/api/workshop/tasks/{task1_id}/review",
            headers=sm_headers,
            json={"decision": "APPROVE"},
        ).status_code == 409
        assert client.patch(
            f"/api/workshop/tasks/{task1_id}/status",
            headers=tech_headers,
            json={"status": "COMPLETED"},
        ).status_code == 403

        # Checklist gate blocks early submission (400)
        assert (
            client.patch(
                f"/api/workshop/tasks/{task1_id}/status",
                headers=tech_headers,
                json={"status": "PENDING_APPROVAL"},
            ).status_code
            == 400
        )

        for item in chk:
            assert (
                client.patch(
                    f"/api/workshop/services/{gs_sr}/checklist/{item['id']}",
                    headers=tech_headers,
                    json={"status": "COMPLETED"},
                ).status_code
                == 200
            )

        assert (
            client.patch(
                f"/api/workshop/tasks/{task1_id}/status",
                headers=tech_headers,
                json={"status": "PENDING_APPROVAL", "work_notes": "All GS checks completed"},
            ).status_code
            == 200
        )

        assert client.post(
            f"/api/workshop/tasks/{task1_id}/review",
            headers=sm_headers,
            json={"decision": "unexpected"},
        ).status_code == 400
        assert client.post(
            f"/api/workshop/tasks/{task1_id}/review",
            headers=sm_headers,
            json={"decision": "REJECT"},
        ).status_code == 400

        # Technician cannot self-approve (403)
        assert (
            client.post(
                f"/api/workshop/tasks/{task1_id}/review",
                headers=tech_headers,
                json={"decision": "APPROVE"},
            ).status_code
            == 403
        )

        rework = client.post(
            f"/api/workshop/tasks/{task1_id}/review",
            headers=sm_headers,
            json={"decision": "REJECT", "reason": "Recheck the brakes"},
        )
        assert rework.status_code == 200
        assert rework.json()["data"]["status"] == "REWORK_REQUIRED"
        assert client.post(
            f"/api/workshop/tasks/{task1_id}/review",
            headers=sm_headers,
            json={"decision": "APPROVE"},
        ).status_code == 409
        assert client.patch(
            f"/api/workshop/tasks/{task1_id}/status",
            headers=tech_headers,
            json={"status": "PENDING_APPROVAL", "work_notes": "Brakes rechecked"},
        ).status_code == 200

        # Service Manager approves submitted rework and closes the service order
        assert (
            client.post(
                f"/api/workshop/tasks/{task1_id}/review",
                headers=sm_headers,
                json={"decision": "APPROVE"},
            ).status_code
            == 200
        )
        assert client.patch(
            f"/api/workshop/tasks/{task1_id}/status",
            headers=tech_headers,
            json={"status": "ASSIGNED"},
        ).status_code == 409
        assert (
            client.post(
                f"/api/workshop/services/{gs_sr}/complete",
                headers=sm_headers,
                json={"work_summary": "Completed"},
            ).status_code
            == 200
        )
    finally:
        app.dependency_overrides.clear()


def test_wave5_inventory_routes():
    session = _make_sqlite_session()
    seed_database(session)
    app.dependency_overrides[get_session] = lambda: session
    client = TestClient(app)

    try:
        # Unauthenticated blocked (401)
        assert client.get("/api/inventory/parts").status_code == 401

        inv_login = client.post(
            "/api/auth/login",
            json={"identifier": "inventory@metroford.com", "password": "Ford@2026!"},
        )
        assert inv_login.status_code == 200
        inv_headers = {"Authorization": f"Bearer {inv_login.json()['access_token']}"}

        parts_res = client.get("/api/inventory/parts", headers=inv_headers)
        assert parts_res.status_code == 200 and len(parts_res.json()["data"]) >= 10
        first_part = parts_res.json()["data"][0]

        # Stock adjustment & movement tracking + negative stock guard
        adj = client.patch(
            f"/api/inventory/parts/{first_part['id']}/stock",
            headers=inv_headers,
            json={"quantity_delta": 5, "reason": "Supplier delivery"},
        )
        assert adj.status_code == 200
        assert adj.json()["data"]["on_hand_qty"] == first_part["on_hand_qty"] + 5

        neg = client.patch(
            f"/api/inventory/parts/{first_part['id']}/stock",
            headers=inv_headers,
            json={"quantity_delta": -9999, "reason": "Negative check"},
        )
        assert neg.status_code == 409
    finally:
        app.dependency_overrides.clear()


def test_technician_workspace_and_workshop_access_are_scoped():
    session = _make_sqlite_session()
    seed_database(session)
    app.dependency_overrides[get_session] = lambda: session
    client = TestClient(app)
    try:
        tech = session.scalar(select(User).where(User.email == "amit.gs@metroford.com"))
        other = session.scalar(select(User).where(User.email == "suresh.gs@metroford.com"))
        gs_booking = session.scalar(select(Booking).where(Booking.booking_number == "BK-1003"))
        repair_booking = session.scalar(select(Booking).where(Booking.booking_number == "BK-1002"))
        gs = ServiceOrder(booking_id=gs_booking.id, odometer=1, status="IN_PROGRESS",
                          service_type="GENERAL", check_in_at=datetime.now())
        repair = ServiceOrder(booking_id=repair_booking.id, odometer=1, status="IN_PROGRESS",
                              service_type="REPAIR", check_in_at=datetime.now())
        session.add_all([gs, repair])
        session.flush()
        own = ServiceTask(service_order_id=gs.id, description="Own", task_type="GENERAL",
                          assigned_user_id=tech.id, status="ASSIGNED")
        other_task = ServiceTask(service_order_id=gs.id, description="Other", task_type="GENERAL",
                                 assigned_user_id=other.id, status="ASSIGNED")
        wrong_group = ServiceTask(service_order_id=repair.id, description="Repair", task_type="REPAIR",
                                  assigned_user_id=tech.id, status="ASSIGNED")
        wrong_task_type = ServiceTask(service_order_id=gs.id, description="Wrong group", task_type="REPAIR",
                                      assigned_user_id=tech.id, status="ASSIGNED")
        checklist = ServiceChecklist(service_order_id=repair.id, item_key="check", label="Check")
        session.add_all([own, other_task, wrong_group, wrong_task_type, checklist])
        session.commit()
        login = client.post("/api/auth/login", json={"identifier": tech.email, "password": "Ford@2026!"})
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

        assert client.get("/api/auth/me", headers=headers).json()["data"]["user"]["employee"]["roleGroup"] == "GENERAL"
        data = client.get("/api/dealer/workspace", headers=headers).json()["data"]
        assert {t["id"] for t in data["serviceTasks"]} == {str(own.id)}
        assert {s["id"] for s in data["serviceRecords"]} == {str(gs.id)}
        assert len(data["customers"]) == 1
        assert client.get(f"/api/workshop/services/{repair.id}/checklist", headers=headers).status_code == 403
        assert client.patch(f"/api/workshop/services/{repair.id}/checklist/{checklist.id}",
                            headers=headers, json={"status": "COMPLETED"}).status_code == 403
        assert client.patch(f"/api/workshop/tasks/{wrong_group.id}/status",
                            headers=headers, json={"status": "IN_PROGRESS"}).status_code == 403
        assert client.patch(f"/api/workshop/tasks/{wrong_task_type.id}/status",
                            headers=headers, json={"status": "IN_PROGRESS"}).status_code == 403
        part = client.get("/api/inventory/parts", headers=headers).json()["data"][0]
        assert client.post(f"/api/workshop/tasks/{other_task.id}/parts-consume", headers=headers,
                           json={"part_id": part["id"], "quantity": 1}).status_code == 403
        request = {"part_id": part["id"], "service_order_id": str(gs.id),
                   "task_id": str(other_task.id), "quantity": 1}
        assert client.post("/api/inventory/parts-requests", headers=headers, json=request).status_code == 403
        request["task_id"] = str(own.id)
        assert client.post("/api/inventory/parts-requests", headers=headers, json=request).status_code == 201
        assert client.post("/api/workshop/services/check-in", headers=headers,
                           json={"booking_id": str(repair_booking.id)}).status_code == 403
        assert client.get("/api/inventory/stock-movements", headers=headers).status_code == 403
        tech.role_group = None
        session.commit()
        assert client.get("/api/dealer/workspace", headers=headers).status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_service_desk_cannot_approve_and_only_inventory_manager_can_adjust_stock():
    session = _make_sqlite_session()
    seed_database(session)
    app.dependency_overrides[get_session] = lambda: session
    client = TestClient(app)
    try:
        def headers_for(email):
            response = client.post("/api/auth/login", json={"identifier": email, "password": "Ford@2026!"})
            assert response.status_code == 200
            return {"Authorization": f"Bearer {response.json()['access_token']}"}

        desk = headers_for("desk@metroford.com")
        manager = headers_for("manager@metroford.com")
        admin = headers_for("admin@metroford.com")
        inventory = headers_for("inventory@metroford.com")
        booking = session.scalar(select(Booking).where(Booking.booking_number == "BK-1002"))
        checkin = client.post("/api/workshop/services/check-in", headers=desk,
                              json={"booking_id": str(booking.id), "service_type": "REPAIR"})
        assert checkin.status_code == 201
        order_id = checkin.json()["data"]["id"]
        assert client.post(f"/api/workshop/services/{order_id}/repair-plan/review",
                           headers=desk, json={"decision": "APPROVE"}).status_code == 403
        assert client.post(f"/api/workshop/services/{order_id}/repair-plan/review",
                           headers=manager, json={"decision": "APPROVE"}).status_code == 409
        repair_tech = session.scalar(select(User).where(User.email == "vikram.rep@metroford.com"))
        assignment = {"technician_user_id": str(repair_tech.id), "title": "Repair"}
        assert client.post(f"/api/workshop/services/{order_id}/assign",
                           headers=manager, json=assignment).status_code == 409
        assert client.post(f"/api/workshop/services/{order_id}/repair-plan/revise",
                           headers=manager, json={"items": []}).status_code == 201
        assert client.post(f"/api/workshop/services/{order_id}/repair-plan/review",
                           headers=manager, json={"decision": "INVALID"}).status_code == 400
        assert client.post(f"/api/workshop/services/{order_id}/repair-plan/review",
                           headers=manager, json={"decision": "APPROVE", "customer_approved": True}).status_code == 200
        assert client.post(f"/api/workshop/services/{order_id}/assign",
                           headers=manager, json=assignment).status_code == 409
        workspace = client.get("/api/dealer/workspace", headers=manager).json()["data"]
        proposal = next(p for p in workspace["proposals"] if p["service_order_id"] == order_id)
        assert proposal["manager_status"] == "APPROVED"
        assert proposal["customer_status"] == "PENDING"
        app.dependency_overrides[get_current_customer] = lambda: session.get(Customer, booking.customer_id)
        assert client.post(f"/api/proposals/{proposal['id']}/decision",
                           json={"decision": "APPROVED"}).status_code == 200
        assert client.post(f"/api/workshop/services/{order_id}/assign",
                           headers=manager, json=assignment).status_code == 201
        part = client.get("/api/inventory/parts", headers=inventory).json()["data"][0]
        url = f"/api/inventory/parts/{part['id']}/stock"
        assert client.patch(url, headers=admin, json={"quantity_delta": 1, "reason": "PO restock"}).status_code == 403
        assert client.patch(url, headers=inventory, json={"quantity_delta": 1}).status_code == 400
        assert client.patch(url, headers=inventory, json={"quantity_delta": 1, "reason": "PO restock"}).status_code == 200
    finally:
        app.dependency_overrides.clear()


def test_general_conversion_requires_customer_approval_before_manager_review():
    session = _make_sqlite_session()
    seed_database(session)
    app.dependency_overrides[get_session] = lambda: session
    client = TestClient(app)
    try:
        login = client.post(
            "/api/auth/login",
            json={"identifier": "manager@metroford.com", "password": "Ford@2026!"},
        )
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
        booking = session.scalar(select(Booking).where(Booking.booking_number == "BK-1003"))
        checkin = client.post("/api/workshop/services/check-in", headers=headers,
                              json={"booking_id": str(booking.id)})
        order_id = checkin.json()["data"]["id"]
        assert client.post(f"/api/workshop/services/{order_id}/inspections", headers=headers,
                           json={"physicalFindings": "Brake wear", "estimatedDays": 2}).status_code == 201
        assert client.post(f"/api/workshop/services/{order_id}/repair-plan/revise",
                           headers=headers, json={"items": [{"description": "Brake repair", "category": "brakes"}], "estimated_days": 2}).status_code == 201
        response = client.post(f"/api/workshop/services/{order_id}/repair-plan/review",
                               headers=headers, json={"decision": "APPROVE"})
        assert response.status_code == 409
        assert "customer approval" in response.json()["error"]["message"].lower()
        order = session.scalar(select(ServiceOrder).where(ServiceOrder.booking_id == booking.id))
        assert order.repair_plan_status == "PENDING_APPROVAL"
        technician = session.scalar(select(User).where(User.email == "amit.gs@metroford.com"))
        for item in session.scalars(select(ServiceChecklist).where(ServiceChecklist.service_order_id == order.id)):
            item.status = "COMPLETED"
        session.add(ServiceTask(
            service_order_id=order.id,
            description="Completed general service",
            task_type="GENERAL",
            assigned_user_id=technician.id,
            status="COMPLETED",
            manager_approved_at=datetime.now(),
        ))
        session.commit()
        completion = client.post(f"/api/workshop/services/{order_id}/complete", headers=headers, json={})
        assert completion.status_code == 409
        assert "proposal" in completion.json()["error"]["message"].lower()
    finally:
        app.dependency_overrides.clear()


def test_staff_direct_messages_are_private_in_chat_and_workspace():
    rate_limiter.reset()
    session = _make_sqlite_session()
    seed_database(session)
    app.dependency_overrides[get_session] = lambda: session
    client = TestClient(app)
    try:
        def headers_for(email):
            response = client.post("/api/auth/login", json={"identifier": email, "password": "Ford@2026!"})
            assert response.status_code == 200
            return {"Authorization": f"Bearer {response.json()['access_token']}"}

        sender = headers_for("manager@metroford.com")
        recipient = headers_for("inventory@metroford.com")
        outsider = headers_for("amit.gs@metroford.com")
        recipient_id = session.scalar(select(User).where(User.email == "inventory@metroford.com")).id
        response = client.post("/api/staff-chat/messages", headers=sender,
                               json={"message_text": "private", "recipient_user_id": str(recipient_id)})
        assert response.status_code == 201
        message_id = response.json()["data"]["id"]
        for headers in (sender, recipient):
            assert message_id in {m["id"] for m in client.get("/api/staff-chat/messages", headers=headers).json()["data"]}
            assert message_id in {m["id"] for m in client.get("/api/dealer/workspace", headers=headers).json()["data"]["staffChatMessages"]}
        assert message_id not in {m["id"] for m in client.get("/api/staff-chat/messages", headers=outsider).json()["data"]}
        assert message_id not in {m["id"] for m in client.get("/api/dealer/workspace", headers=outsider).json()["data"]["staffChatMessages"]}
    finally:
        app.dependency_overrides.clear()
