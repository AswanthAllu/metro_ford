"""Customer Portal cross-portal integration tests (A-L workflow + data isolation)."""

from datetime import date, timedelta
import os
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://postgres:postgres@localhost:5432/metro_ford")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key-for-mvp-unification-32-chars")

from app.db.models import Base, ServiceType, VehicleModel  # noqa: E402
from app.db.session import get_session  # noqa: E402
from app.main import app  # noqa: E402
from app.seed.seed_data import seed_database  # noqa: E402
from app.services.auth import rate_limiter  # noqa: E402


def _make_pg_or_test_session() -> tuple[Session, callable]:
    db_url = os.environ.get("DATABASE_URL", "")
    if db_url.startswith("postgresql"):
        schema = f"cust_test_{uuid4().hex[:10]}"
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


def _login(client: TestClient, identifier: str, password: str = "Ford@2026!") -> dict[str, str]:
    rate_limiter.reset()
    r = client.post("/api/auth/login", json={"identifier": identifier, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_cross_portal_customer_workflow_a_to_l_and_isolation() -> None:
    session, cleanup = _make_pg_or_test_session()
    seed_database(session)
    if session.scalar(select(ServiceType).where(ServiceType.category == "BOTH")) is None:
        session.add(ServiceType(name="General plus Repair", category="BOTH"))
        session.commit()
    app.dependency_overrides[get_session] = lambda: session
    client = TestClient(app)

    try:
        desk_h = _login(client, "desk@metroford.com")
        sm_h = _login(client, "manager@metroford.com")

        # A. Create customer and vehicle through Service Desk
        email = f"cust.e2e.{uuid4().hex[:6]}@example.com"
        phone = f"98800{uuid4().hex[:5]}"
        c_res = client.post(
            "/api/dealer/customers",
            headers=desk_h,
            json={"fullName": "Rohan Verma", "phone": phone, "email": email, "address": "100 Indiranagar"},
        )
        assert c_res.status_code == 201, c_res.text
        cust_id = c_res.json()["data"]["id"]

        model = session.scalar(select(VehicleModel))
        assert model is not None
        plate = f"KA05CP{uuid4().hex[:4].upper()}"
        vin = f"1FTFW1E89CP{uuid4().hex[:6].upper()}"
        v_res = client.post(
            "/api/dealer/vehicles",
            headers=desk_h,
            json={
                "customerId": cust_id,
                "modelId": str(model.id),
                "registrationNumber": plate,
                "vin": vin,
                "year": 2024,
                "color": "Velocity Blue",
                "odometerKm": 21000,
            },
        )
        assert v_res.status_code == 201, v_res.text
        veh_id = v_res.json()["data"]["id"]

        # B. Log in as that customer
        cust_h = _login(client, email, "FordCustomer#2026")

        # C. Verify correct vehicle appears and no internal/other-customer data leaks
        cust_ws = client.get("/api/dealer/workspace", headers=cust_h)
        assert cust_ws.status_code == 200
        ws_data = cust_ws.json()["data"]
        assert [c["id"] for c in ws_data["customers"]] == [cust_id]
        assert [v["id"] for v in ws_data["vehicles"]] == [veh_id]
        assert ws_data["parts"] == []
        assert ws_data["technicians"] == []
        assert ws_data["serviceTasks"] == []
        assert ws_data["partsRequests"] == []
        assert ws_data["stockMovements"] == []
        assert ws_data["staffChatMessages"] == []

        # D. Create a General Service booking as the customer
        gs_st = session.scalar(select(ServiceType).where(ServiceType.category == "SERVICE"))
        assert gs_st is not None
        today = date.today()
        tomorrow = today + timedelta(days=1)
        b_res = client.post(
            "/api/bookings",
            headers=cust_h,
            json={
                "vehicle_id": veh_id,
                "service_type_id": str(gs_st.id),
                "booking_date": f"{today.isoformat()}T09:30:00",
                "customer_concern": "30k km periodic service and brake check",
                "duration_days": 1,
                "source": "CUSTOMER",
            },
        )
        assert b_res.status_code == 201, b_res.text
        booking_id = b_res.json()["id"]

        # E. Verify the booking in Service Desk
        desk_ws = client.get("/api/dealer/workspace", headers=desk_h)
        assert desk_ws.status_code == 200
        assert any(
            b["id"] == booking_id and b["status"] == "CONFIRMED"
            for b in desk_ws.json()["data"]["bookings"]
        )

        # F. Check in the vehicle through Service Desk
        checkin = client.post(
            "/api/workshop/services/check-in",
            headers=desk_h,
            json={
                "booking_id": booking_id,
                "service_type": "GENERAL",
                "odometer": 21250,
                "concern": "30k km periodic service and brake check",
                "initial_notes": "Checked in by Service Desk",
            },
        )
        assert checkin.status_code == 201, checkin.text
        sr_id = checkin.json()["data"]["id"]

        # G. Verify check-in status in Customer Portal
        cust_ws2 = client.get("/api/dealer/workspace", headers=cust_h).json()["data"]
        assert any(b["id"] == booking_id and b["status"] == "CHECKED_IN" for b in cust_ws2["bookings"])
        assert any(sr["id"] == sr_id and sr["status"] == "CHECKED_IN" for sr in cust_ws2["serviceRecords"])
        hist = client.get("/api/customers/me/history", headers=cust_h)
        assert hist.status_code == 200
        assert any(h["booking_id"] == booking_id and h["service_order_status"] == "CHECKED_IN" for h in hist.json())

        # H. Create inspection + repair proposal through Service Manager
        insp = client.post(
            f"/api/workshop/services/{sr_id}/inspections",
            headers=sm_h,
            json={
                "physicalFindings": "Front brake rotors scored and pads worn",
                "diagnosticObservations": "Brake pulsation under load",
                "repairCategoryId": "brakes",
                "estimatedDays": 2,
                "recommendedPartIds": [],
            },
        )
        assert insp.status_code == 201, insp.text

        revise = client.post(
            f"/api/workshop/services/{sr_id}/repair-plan/revise",
            headers=sm_h,
            json={
                "items": [{"description": "Replace front brake pads and rotors", "category": "brakes", "estimated_cost": 4500}],
                "estimated_days": 2,
                "estimated_total": 4500,
                "notes": "Requires 2-day repair bay allocation",
            },
        )
        assert revise.status_code == 201, revise.text
        prop_id = revise.json()["data"]["id"]

        # Manager cannot finalize approval before customer approves
        premature = client.post(
            f"/api/workshop/services/{sr_id}/repair-plan/review",
            headers=sm_h,
            json={"decision": "APPROVE"},
        )
        assert premature.status_code == 409

        # I. Approve the proposal through Customer Portal
        cust_dec = client.post(
            f"/api/proposals/{prop_id}/decision",
            headers=cust_h,
            json={"decision": "APPROVED"},
        )
        assert cust_dec.status_code == 200, cust_dec.text
        assert cust_dec.json()["customer_status"] == "APPROVED"

        # J. Verify customer approval in Service Manager workspace
        sm_ws = client.get("/api/dealer/workspace", headers=sm_h).json()["data"]
        assert any(
            p["id"] == prop_id and p["customer_status"] == "APPROVED" and p["manager_status"] == "PENDING"
            for p in sm_ws["proposals"]
        )

        # K. Complete Service Manager approval + Service Plus conversion
        mgr_rev = client.post(
            f"/api/workshop/services/{sr_id}/repair-plan/review",
            headers=sm_h,
            json={"decision": "APPROVE"},
        )
        assert mgr_rev.status_code == 200, mgr_rev.text

        conv = client.post(
            f"/api/workshop/services/{sr_id}/convert",
            headers=sm_h,
            json={"start_date": tomorrow.isoformat()},
        )
        assert conv.status_code == 200, conv.text

        # L. Verify conversion is reflected correctly in Customer Portal (service_type=BOTH, repair dates, duration)
        cust_ws3 = client.get("/api/dealer/workspace", headers=cust_h).json()["data"]
        converted_bk = next(b for b in cust_ws3["bookings"] if b["id"] == booking_id)
        assert converted_bk["service_type"] == "BOTH"
        assert converted_bk["duration_days"] == 2
        repair_allocs = [
            a["date"]
            for a in cust_ws3["bookingAllocations"]
            if a["booking_id"] == booking_id and a["service_type"] == "REPAIR"
        ]
        assert sorted(repair_allocs) == [
            tomorrow.isoformat(),
            (tomorrow + timedelta(days=1)).isoformat(),
        ]
        converted_sr = next(sr for sr in cust_ws3["serviceRecords"] if sr["id"] == sr_id)
        assert converted_sr["repair_plan_status"] == "APPROVED"
    finally:
        app.dependency_overrides.clear()
        cleanup()
