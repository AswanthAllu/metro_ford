"""Service Desk Portal integration tests (Customers, Vehicles, Bookings, Check-In, Visibility, RBAC)."""

from datetime import date, datetime, time, timedelta
import os
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://postgres:postgres@localhost:5432/metro_ford")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key-for-mvp-unification-32-chars")

from app.db.models import Base, Customer, Part, ServiceType, User, Vehicle, VehicleModel  # noqa: E402
from app.db.session import get_session  # noqa: E402
from app.main import app  # noqa: E402
from app.seed.seed_data import seed_database  # noqa: E402
from app.services.auth import rate_limiter  # noqa: E402


def _make_pg_or_test_session() -> tuple[Session, callable]:
    db_url = os.environ.get("DATABASE_URL", "")
    if db_url.startswith("postgresql"):
        schema = f"sd_test_{uuid4().hex[:10]}"
        admin = create_engine(db_url)
        with admin.begin() as conn:
            conn.execute(text(f'CREATE SCHEMA "{schema}"'))
        engine = create_engine(db_url, connect_args={"options": f"-csearch_path={schema}"})
        Base.metadata.create_all(engine)
        session = Session(engine)

        def cleanup() -> None:
            session.close()
            engine.dispose()
            with admin.begin() as conn:
                conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
            admin.dispose()

        return session, cleanup

    from tests.test_mvp_unification import _make_sqlite_session
    session = _make_sqlite_session()
    return session, session.close


def _login(client: TestClient, email: str) -> dict[str, str]:
    rate_limiter.reset()
    r = client.post("/api/auth/login", json={"identifier": email, "password": "Ford@2026!"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_service_desk_customer_vehicle_booking_checkin_and_rbac() -> None:
    session, cleanup = _make_pg_or_test_session()
    seed_database(session)
    app.dependency_overrides[get_session] = lambda: session
    client = TestClient(app)

    try:
        desk_h = _login(client, "desk@metroford.com")
        sm_h = _login(client, "manager@metroford.com")
        inv_h = _login(client, "inventory@metroford.com")
        tech_h = _login(client, "amit.gs@metroford.com")

        # 1. Create & update customer (with duplicate phone/email protection)
        email = f"sd.cust.{uuid4().hex[:6]}@example.com"
        phone = f"99900{uuid4().hex[:5]}"
        c_res = client.post(
            "/api/dealer/customers",
            headers=desk_h,
            json={"fullName": "Priya Nair", "phone": phone, "email": email, "address": "12 MG Road"},
        )
        assert c_res.status_code == 201, c_res.text
        cust_id = c_res.json()["data"]["id"]

        dup_phone = client.post(
            "/api/dealer/customers",
            headers=desk_h,
            json={"fullName": "Other", "phone": phone, "email": "other@example.com", "address": ""},
        )
        assert dup_phone.status_code == 409

        c_upd = client.put(
            f"/api/dealer/customers/{cust_id}",
            headers=desk_h,
            json={"fullName": "Priya Nair-Updated", "address": "44 Residency Rd"},
        )
        assert c_upd.status_code == 200, c_upd.text
        assert c_upd.json()["data"]["full_name"] == "Priya Nair-Updated"

        # 2. Create & update vehicle (with duplicate plate/VIN protection)
        model = session.scalar(select(VehicleModel))
        assert model is not None
        plate = f"KA01SD{uuid4().hex[:4].upper()}"
        vin = f"1FTFW1E89SD{uuid4().hex[:6].upper()}"
        v_res = client.post(
            "/api/dealer/vehicles",
            headers=desk_h,
            json={
                "customerId": cust_id,
                "modelId": str(model.id),
                "registrationNumber": plate,
                "vin": vin,
                "year": 2024,
                "color": "Iconic Silver",
                "odometerKm": 14500,
            },
        )
        assert v_res.status_code == 201, v_res.text
        veh_id = v_res.json()["data"]["id"]

        dup_vin = client.post(
            "/api/dealer/vehicles",
            headers=desk_h,
            json={
                "customerId": cust_id,
                "modelId": str(model.id),
                "registrationNumber": f"KA01XX{uuid4().hex[:4].upper()}",
                "vin": vin,
                "year": 2024,
                "color": "Black",
                "odometerKm": 1000,
            },
        )
        assert dup_vin.status_code == 409

        v_upd = client.put(
            f"/api/dealer/vehicles/{veh_id}",
            headers=desk_h,
            json={"odometerKm": 15200, "color": "Carbonized Gray"},
        )
        assert v_upd.status_code == 200, v_upd.text
        assert v_upd.json()["data"]["odometer_km"] == 15200

        # 3. Create 2-day Repair booking + duplicate overlapping booking rejection
        repair_st = session.scalar(select(ServiceType).where(ServiceType.category == "REPAIR"))
        gs_st = session.scalar(select(ServiceType).where(ServiceType.category == "SERVICE"))
        assert repair_st is not None and gs_st is not None

        today = date.today()
        tomorrow = today + timedelta(days=1)

        cap_before = client.get(f"/api/bookings/capacity?booking_date={today.isoformat()}")
        assert cap_before.status_code == 200
        assert cap_before.json()["general_service_limit"] == 20
        assert cap_before.json()["repair_limit"] == 5
        rem_today_before = cap_before.json()["repair_available"]

        b_res = client.post(
            "/api/bookings",
            headers=desk_h,
            json={
                "customer_id": cust_id,
                "vehicle_id": veh_id,
                "service_type_id": str(repair_st.id),
                "booking_date": f"{today.isoformat()}T10:00:00",
                "customer_concern": "Transmission shudder at 60 km/h",
                "duration_days": 2,
                "source": "STAFF",
            },
        )
        assert b_res.status_code == 201, b_res.text
        booking_id = b_res.json()["id"]

        cap_after = client.get(f"/api/bookings/capacity?booking_date={today.isoformat()}")
        assert cap_after.json()["repair_available"] == rem_today_before - 1

        # Overlapping booking for same vehicle on day 2 must be rejected (409)
        overlap_res = client.post(
            "/api/bookings",
            headers=desk_h,
            json={
                "customer_id": cust_id,
                "vehicle_id": veh_id,
                "service_type_id": str(gs_st.id),
                "booking_date": f"{tomorrow.isoformat()}T11:00:00",
                "customer_concern": "Oil change",
                "duration_days": 1,
                "source": "STAFF",
            },
        )
        assert overlap_res.status_code == 409

        # Reschedule 2-day Repair to tomorrow..day+2 (must succeed without self-double-counting)
        resched = client.patch(
            f"/api/bookings/{booking_id}/reschedule",
            headers=desk_h,
            json={"booking_date": f"{tomorrow.isoformat()}T10:00:00"},
        )
        assert resched.status_code == 200, resched.text

        # 4. Reception check-in & visibility to Customer and Service Manager
        checkin = client.post(
            "/api/workshop/services/check-in",
            headers=desk_h,
            json={
                "booking_id": booking_id,
                "service_type": "REPAIR",
                "odometer": 15350,
                "concern": "Transmission shudder at 60 km/h",
                "initial_notes": "Customer dropped off keys at reception.",
            },
        )
        assert checkin.status_code == 201, checkin.text
        sr_id = checkin.json()["data"]["id"]

        # Visible to Service Manager workspace
        sm_ws = client.get("/api/dealer/workspace", headers=sm_h)
        assert sm_ws.status_code == 200
        sm_data = sm_ws.json()["data"]
        assert any(c["id"] == cust_id for c in sm_data["customers"])
        assert any(v["id"] == veh_id for v in sm_data["vehicles"])
        assert any(b["id"] == booking_id and b["status"] == "CHECKED_IN" for b in sm_data["bookings"])
        assert any(sr["id"] == sr_id for sr in sm_data["serviceRecords"])

        # Visible to the Customer's own workspace
        cust_h = _login(client, email) if False else None  # customer created by staff has default password
        cust_login = client.post(
            "/api/auth/login",
            json={"identifier": email, "password": "FordCustomer#2026"},
        )
        assert cust_login.status_code == 200, cust_login.text
        cust_h = {"Authorization": f"Bearer {cust_login.json()['access_token']}"}
        cust_ws = client.get("/api/dealer/workspace", headers=cust_h)
        assert cust_ws.status_code == 200
        assert any(b["id"] == booking_id for b in cust_ws.json()["data"]["bookings"])

        # 5. RBAC isolation: Service Desk cannot approve repair plans, assign techs, or approve inventory requests
        assert client.post(
            f"/api/workshop/services/{sr_id}/repair-plan/review",
            headers=desk_h,
            json={"decision": "APPROVE"},
        ).status_code == 403

        tech = session.scalar(select(User).where(User.email == "amit.gs@metroford.com"))
        assert tech is not None
        assert client.post(
            f"/api/workshop/services/{sr_id}/assign",
            headers=desk_h,
            json={"technician_user_id": str(tech.id), "title": "Check", "required_skill": "general_service"},
        ).status_code == 403

        part = session.scalar(select(Part))
        assert part is not None
        assert client.post(
            f"/api/inventory/parts-requests/{uuid4()}/review",
            headers=desk_h,
            json={"decision": "APPROVE"},
        ).status_code == 403

        assert client.patch(
            f"/api/inventory/parts/{part.id}/stock",
            headers=desk_h,
            json={"quantity_delta": 1, "reason": "Unauthorized"},
        ).status_code == 403
    finally:
        app.dependency_overrides.clear()
        cleanup()
