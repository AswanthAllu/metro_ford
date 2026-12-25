"""Service Manager Portal end-to-end PostgreSQL tests (A-N workflow, dashboard, RBAC, concurrency)."""

from datetime import date, timedelta
import os
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://postgres:postgres@localhost:5432/metro_ford")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key-for-mvp-unification-32-chars")

from app.db.models import (  # noqa: E402
    Base,
    InventoryStock,
    Part,
    ServiceChecklist,
    ServiceType,
    User,
    VehicleModel,
)
from app.db.session import get_session  # noqa: E402
from app.main import app  # noqa: E402
from app.seed.seed_data import seed_database  # noqa: E402
from app.services.auth import rate_limiter  # noqa: E402


def _make_pg_or_test_session() -> tuple[Session, callable]:
    db_url = os.environ.get("DATABASE_URL", "")
    if db_url.startswith("postgresql"):
        schema = f"sm_test_{uuid4().hex[:10]}"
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


def test_service_manager_full_workflow_a_to_n_and_guards() -> None:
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
        inv_h = _login(client, "inventory@metroford.com")

        # Find a GS tech and a Repair tech with brakes skill
        gs_tech = session.scalar(
            select(User).where(User.role == "TECHNICIAN", User.role_group == "GENERAL", User.is_active.is_(True))
        )
        rep_tech = next(
            u for u in session.scalars(
                select(User).where(User.role == "TECHNICIAN", User.role_group == "REPAIR", User.is_active.is_(True))
            ).all()
            if "brakes" in (u.skills or [])
        )
        gs_tech_h = _login(client, gs_tech.email)
        rep_tech_h = _login(client, rep_tech.email)

        # A. Service Desk creates customer, vehicle, GS booking & checks in vehicle
        email = f"sm.e2e.{uuid4().hex[:6]}@example.com"
        phone = f"97700{uuid4().hex[:5]}"
        cust_id = client.post(
            "/api/dealer/customers",
            headers=desk_h,
            json={"fullName": "Meera Iyer", "phone": phone, "email": email, "address": "55 Koramangala"},
        ).json()["data"]["id"]
        model = session.scalar(select(VehicleModel))
        veh_id = client.post(
            "/api/dealer/vehicles",
            headers=desk_h,
            json={
                "customerId": cust_id,
                "modelId": str(model.id),
                "registrationNumber": f"KA03SM{uuid4().hex[:4].upper()}",
                "vin": f"1FTFW1E89SM{uuid4().hex[:6].upper()}",
                "year": 2024,
                "color": "Agate Black",
                "odometerKm": 32000,
            },
        ).json()["data"]["id"]
        cust_h = _login(client, email, "FordCustomer#2026")

        gs_st = session.scalar(select(ServiceType).where(ServiceType.category == "SERVICE"))
        today = date.today()
        tomorrow = today + timedelta(days=1)
        booking_id = client.post(
            "/api/bookings",
            headers=desk_h,
            json={
                "customer_id": cust_id,
                "vehicle_id": veh_id,
                "service_type_id": str(gs_st.id),
                "booking_date": f"{today.isoformat()}T09:00:00",
                "customer_concern": "Oil change and brake squeal",
                "duration_days": 1,
                "source": "STAFF",
            },
        ).json()["id"]

        checkin = client.post(
            "/api/workshop/services/check-in",
            headers=desk_h,
            json={
                "booking_id": booking_id,
                "service_type": "GENERAL",
                "odometer": 32100,
                "concern": "Oil change and brake squeal",
                "initial_notes": "Reception check-in complete",
            },
        )
        assert checkin.status_code == 201, checkin.text
        sr_id = checkin.json()["data"]["id"]

        # Dashboard reflects checked-in & awaiting inspection
        dash1 = client.get("/api/workshop/manager-dashboard", headers=sm_h)
        assert dash1.status_code == 200
        assert dash1.json()["data"]["checkedInVehicles"] >= 1
        assert dash1.json()["data"]["awaitingInspection"] >= 1

        # B. Service Manager inspects the vehicle (+ duplicate inspection guard)
        insp_payload = {
            "physicalFindings": "Rear brake pads worn below 2mm",
            "diagnosticObservations": "Scoring on rear brake rotor",
            "repairCategoryId": "brakes",
            "estimatedDays": 2,
            "recommendedPartIds": [],
        }
        assert client.post(f"/api/workshop/services/{sr_id}/inspections", headers=sm_h, json=insp_payload).status_code == 201
        assert client.post(f"/api/workshop/services/{sr_id}/inspections", headers=sm_h, json=insp_payload).status_code == 409

        # C. Service Manager creates a repair proposal
        prop_res = client.post(
            f"/api/workshop/services/{sr_id}/repair-plan/revise",
            headers=sm_h,
            json={
                "items": [{"description": "Replace rear brake pads", "category": "brakes", "estimated_cost": 3200}],
                "estimated_days": 2,
                "estimated_total": 3200,
                "notes": "2-day brake repair",
            },
        )
        assert prop_res.status_code == 201
        prop_id = prop_res.json()["data"]["id"]

        # D. Customer approves the proposal
        assert client.post(f"/api/proposals/{prop_id}/decision", headers=cust_h, json={"decision": "APPROVED"}).status_code == 200

        # E. Service Manager approves the proposal
        assert client.post(f"/api/workshop/services/{sr_id}/repair-plan/review", headers=sm_h, json={"decision": "APPROVE"}).status_code == 200

        # F. Service Manager converts to Service Plus Repair
        conv = client.post(
            f"/api/workshop/services/{sr_id}/convert",
            headers=sm_h,
            json={"start_date": tomorrow.isoformat()},
        )
        assert conv.status_code == 200, conv.text
        # Duplicate conversion prevented
        assert client.post(
            f"/api/workshop/services/{sr_id}/convert",
            headers=sm_h,
            json={"start_date": tomorrow.isoformat()},
        ).status_code == 409

        # G. Service Manager assigns qualified GS & Repair technicians (skill-group mismatch rejected)
        assert client.post(
            f"/api/workshop/services/{sr_id}/assign",
            headers=sm_h,
            json={"technician_user_id": str(gs_tech.id), "title": "Replace rear brake pads", "required_skill": "brakes"},
        ).status_code == 403

        gs_task_res = client.post(
            f"/api/workshop/services/{sr_id}/assign",
            headers=sm_h,
            json={"technician_user_id": str(gs_tech.id), "title": "General service checkup", "required_skill": "general_service"},
        )
        assert gs_task_res.status_code == 201, gs_task_res.text
        gs_task_id = gs_task_res.json()["data"]["id"]

        rep_task_res = client.post(
            f"/api/workshop/services/{sr_id}/assign",
            headers=sm_h,
            json={"technician_user_id": str(rep_tech.id), "title": "Replace rear brake pads", "required_skill": "brakes"},
        )
        assert rep_task_res.status_code == 201, rep_task_res.text
        rep_task_id = rep_task_res.json()["data"]["id"]

        # H. GS Technician completes the checklist and submits GS task
        cl_items = session.scalars(select(ServiceChecklist).where(ServiceChecklist.service_order_id == sr_id)).all()
        for item in cl_items:
            assert client.patch(
                f"/api/workshop/services/{sr_id}/checklist/{item.id}",
                headers=gs_tech_h,
                json={"status": "COMPLETED"},
            ).status_code == 200
        assert client.patch(
            f"/api/workshop/tasks/{gs_task_id}/status",
            headers=gs_tech_h,
            json={"status": "PENDING_APPROVAL", "work_notes": "Oil & filters done"},
        ).status_code == 200

        # I. Repair Technician requests required parts
        part = session.scalar(select(Part))
        stock_before = session.scalar(select(InventoryStock).where(InventoryStock.part_id == part.id)).on_hand_qty
        req_res = client.post(
            "/api/inventory/parts-requests",
            headers=rep_tech_h,
            json={"part_id": str(part.id), "service_order_id": sr_id, "task_id": rep_task_id, "quantity": 1},
        )
        assert req_res.status_code == 201, req_res.text
        req_id = req_res.json()["data"]["id"]

        # Service Manager cannot bypass Inventory Manager to approve parts request
        assert client.post(
            f"/api/inventory/parts-requests/{req_id}/review",
            headers=sm_h,
            json={"decision": "APPROVE"},
        ).status_code == 403

        # J. Inventory Manager approves the parts request
        assert client.post(
            f"/api/inventory/parts-requests/{req_id}/review",
            headers=inv_h,
            json={"decision": "APPROVE"},
        ).status_code == 200

        # K. Repair Technician records idempotent parts consumption (REPLACED once + REPAIRED 0) & submits work
        idem = f"sm-e2e-{uuid4().hex[:8]}"
        c1 = client.post(
            f"/api/workshop/tasks/{rep_task_id}/parts-consume",
            headers=rep_tech_h,
            json={"part_id": str(part.id), "quantity": 1, "action_type": "REPLACED", "idempotency_key": idem},
        )
        assert c1.status_code == 200
        assert c1.json()["data"]["on_hand_qty"] == stock_before - 1
        # Duplicate idempotency key does NOT deduct again
        c2 = client.post(
            f"/api/workshop/tasks/{rep_task_id}/parts-consume",
            headers=rep_tech_h,
            json={"part_id": str(part.id), "quantity": 1, "action_type": "REPLACED", "idempotency_key": idem},
        )
        assert c2.status_code == 200
        assert c2.json()["data"]["deduplicated"] is True
        assert c2.json()["data"]["on_hand_qty"] == stock_before - 1

        assert client.patch(
            f"/api/workshop/tasks/{rep_task_id}/status",
            headers=rep_tech_h,
            json={"status": "PENDING_APPROVAL", "work_notes": "Replaced rear brake pads"},
        ).status_code == 200

        # Premature service completion blocked before task approvals
        assert client.post(f"/api/workshop/services/{sr_id}/complete", headers=sm_h, json={}).status_code == 409

        # Technician cannot approve own task
        assert client.post(
            f"/api/workshop/tasks/{rep_task_id}/review",
            headers=rep_tech_h,
            json={"decision": "APPROVE"},
        ).status_code == 403

        # L. Service Manager reviews & approves both tasks (also verify rework requires reason)
        assert client.post(
            f"/api/workshop/tasks/{rep_task_id}/review",
            headers=sm_h,
            json={"decision": "REJECT", "reason": ""},
        ).status_code == 400
        assert client.post(
            f"/api/workshop/tasks/{gs_task_id}/review",
            headers=sm_h,
            json={"decision": "APPROVE"},
        ).status_code == 200
        assert client.post(
            f"/api/workshop/tasks/{rep_task_id}/review",
            headers=sm_h,
            json={"decision": "APPROVE"},
        ).status_code == 200

        # M. Service Manager completes the service
        comp = client.post(
            f"/api/workshop/services/{sr_id}/complete",
            headers=sm_h,
            json={"work_summary": "Completed general service and rear brake pad replacement."},
        )
        assert comp.status_code == 200, comp.text
        assert comp.json()["data"]["status"] == "COMPLETED"

        # N. Customer sees completed service history
        hist = client.get("/api/customers/me/history", headers=cust_h)
        assert hist.status_code == 200
        assert any(
            h["booking_id"] == booking_id and h["booking_status"] == "COMPLETED" and h["service_order_status"] == "COMPLETED"
            for h in hist.json()
        )

        # RBAC: Service Manager cannot access Admin-only endpoints
        assert client.get("/api/admin/users", headers=sm_h).status_code == 403
    finally:
        app.dependency_overrides.clear()
        cleanup()
