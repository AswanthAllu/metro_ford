import os
from fastapi.testclient import TestClient
from sqlalchemy import select

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://postgres:postgres@localhost:5432/metro_ford")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key-for-mvp-unification-32-chars")

from app.db.models import Booking, User  # noqa: E402
from app.db.session import get_session  # noqa: E402
from app.main import app  # noqa: E402
from app.seed.seed_data import seed_database  # noqa: E402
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

        # Assign task to technician
        t1 = client.post(
            f"/api/workshop/services/{gs_sr}/assign",
            headers=sm_headers,
            json={"technician_user_id": str(tech_user.id), "title": "Routine GS", "required_skill": "general_service"},
        )
        assert t1.status_code == 201
        task1_id = t1.json()["data"]["id"]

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

        # Technician cannot self-approve (403)
        assert (
            client.post(
                f"/api/workshop/tasks/{task1_id}/review",
                headers=tech_headers,
                json={"decision": "APPROVE"},
            ).status_code
            == 403
        )

        # Service Manager approves task -> COMPLETED -> closes service order
        assert (
            client.post(
                f"/api/workshop/tasks/{task1_id}/review",
                headers=sm_headers,
                json={"decision": "APPROVE"},
            ).status_code
            == 200
        )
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
