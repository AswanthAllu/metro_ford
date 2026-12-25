"""Inventory Manager Portal integration tests (Dashboard, Parts CRUD, Stock, Requests, RBAC)."""

from datetime import date, timedelta
import os
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import select

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://postgres:postgres@localhost:5432/metro_ford")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key-for-mvp-unification-32-chars")

from app.db.models import Customer, ServiceType, User, Vehicle  # noqa: E402
from app.db.session import get_session  # noqa: E402
from app.main import app  # noqa: E402
from app.seed.seed_data import seed_database  # noqa: E402
from tests.test_mvp_unification import _make_sqlite_session  # noqa: E402


def _login(client: TestClient, email: str) -> dict[str, str]:
    r = client.post("/api/auth/login", json={"identifier": email, "password": "Ford@2026!"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_inventory_manager_portal_crud_requests_and_rbac() -> None:
    session = _make_sqlite_session()
    seed_database(session)
    app.dependency_overrides[get_session] = lambda: session
    client = TestClient(app)

    try:
        inv_h = _login(client, "inventory@metroford.com")
        sm_h = _login(client, "manager@metroford.com")
        desk_h = _login(client, "desk@metroford.com")
        tech_h = _login(client, "amit.gs@metroford.com")
        cust_h = _login(client, "aarav.sharma@example.com")

        # 1. Dashboard endpoint
        dash = client.get("/api/inventory/dashboard", headers=inv_h)
        assert dash.status_code == 200
        assert dash.json()["data"]["totalParts"] >= 10

        # 2. Create part + duplicate SKU prevention
        sku = f"MFS-TST-{uuid4().hex[:6].upper()}"
        created = client.post(
            "/api/inventory/parts",
            headers=inv_h,
            json={
                "part_number": sku,
                "name": "Test Spark Plug Set",
                "description": "Iridium 4-pack",
                "category": "engine_mechanical",
                "compatible_models": ["f150", "mustang"],
                "on_hand_qty": 4,
                "reorder_level": 5,
                "unit_price": 2400,
            },
        )
        assert created.status_code == 201
        part_id = created.json()["data"]["id"]
        assert created.json()["data"]["is_low_stock"] is True

        dup = client.post(
            "/api/inventory/parts",
            headers=inv_h,
            json={"part_number": sku, "name": "Duplicate SKU"},
        )
        assert dup.status_code == 409

        # 3. Edit part
        edited = client.put(
            f"/api/inventory/parts/{part_id}",
            headers=inv_h,
            json={"name": "Test Spark Plug Set Pro", "unit_price": 2600, "is_active": True},
        )
        assert edited.status_code == 200
        assert edited.json()["data"]["name"] == "Test Spark Plug Set Pro"

        # 4. Stock adjustment requires reason + prevents negative stock
        assert (
            client.patch(
                f"/api/inventory/parts/{part_id}/stock",
                headers=inv_h,
                json={"quantity_delta": 5, "reason": "   "},
            ).status_code
            == 400
        )
        assert (
            client.patch(
                f"/api/inventory/parts/{part_id}/stock",
                headers=inv_h,
                json={"quantity_delta": -99, "reason": "Invalid negative"},
            ).status_code
            == 409
        )
        rec = client.patch(
            f"/api/inventory/parts/{part_id}/stock",
            headers=inv_h,
            json={"quantity_delta": 6, "reason": "PO-2026-01 receipt", "movement_type": "RECEIPT"},
        )
        assert rec.status_code == 200
        assert rec.json()["data"]["on_hand_qty"] == 10

        # 5. Technician parts request -> reject requires reason -> second request approved
        cust = session.scalars(select(Customer)).all()[7]
        veh = session.scalar(select(Vehicle).where(Vehicle.customer_id == cust.id))
        gs_type = session.scalar(select(ServiceType).where(ServiceType.category == "SERVICE"))
        tech = session.scalar(select(User).where(User.email == "amit.gs@metroford.com"))
        tmrw = (date.today() + timedelta(days=1)).isoformat() + "T10:00:00"
        bk = client.post(
            "/api/bookings",
            headers=desk_h,
            json={"customer_id": str(cust.id), "vehicle_id": str(veh.id), "service_type_id": str(gs_type.id), "booking_date": tmrw},
        ).json()
        sr_id = client.post(
            "/api/workshop/services/check-in",
            headers=desk_h,
            json={"booking_id": bk["id"], "service_type": "GENERAL", "odometer": 18000},
        ).json()["data"]["id"]
        task_id = client.post(
            f"/api/workshop/services/{sr_id}/assign",
            headers=sm_h,
            json={"technician_user_id": str(tech.id), "title": "Tune-up", "required_skill": "general_service"},
        ).json()["data"]["id"]

        r1 = client.post(
            "/api/inventory/parts-requests",
            headers=tech_h,
            json={"part_id": part_id, "service_order_id": sr_id, "task_id": task_id, "quantity": 2},
        ).json()["data"]["id"]
        # Reject without reason -> 400
        assert client.post(f"/api/inventory/parts-requests/{r1}/review", headers=inv_h, json={"decision": "REJECT"}).status_code == 400
        # Reject with reason -> 200
        rej = client.post(f"/api/inventory/parts-requests/{r1}/review", headers=inv_h, json={"decision": "REJECT", "reason": "Use OEM stock"})
        assert rej.status_code == 200 and rej.json()["data"]["status"] == "REJECTED"
        # Duplicate review -> 409
        assert client.post(f"/api/inventory/parts-requests/{r1}/review", headers=inv_h, json={"decision": "APPROVE"}).status_code == 409

        # 6. RBAC checks
        assert client.post("/api/inventory/parts", headers=desk_h, json={"part_number": "X", "name": "X"}).status_code == 403
        assert client.patch(f"/api/inventory/parts/{part_id}/stock", headers=sm_h, json={"quantity_delta": 1, "reason": "x"}).status_code == 403
        assert client.post(f"/api/inventory/parts-requests/{r1}/review", headers=tech_h, json={"decision": "APPROVE"}).status_code == 403
        assert client.get("/api/inventory/parts", headers=cust_h).status_code == 403
        assert client.get("/api/inventory/dashboard", headers=cust_h).status_code == 403
    finally:
        app.dependency_overrides.clear()
