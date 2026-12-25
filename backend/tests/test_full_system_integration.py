"""Full 7-role, 17-step workflow, security, and PostgreSQL concurrency integration tests."""

from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
import os
from threading import Barrier
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://postgres:postgres@localhost:5432/metro_ford")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key-for-mvp-unification-32-chars")

from app.core.security import create_access_token  # noqa: E402
from app.config import get_settings  # noqa: E402
from app.db.models import (  # noqa: E402
    Base,
    Booking,
    InventoryStock,
    Part,
    ServiceChecklist,
    ServiceOrder,
    ServiceType,
    User,
    Vehicle,
    VehicleModel,
)
from app.db.session import get_session  # noqa: E402
from app.main import app  # noqa: E402
from app.seed.seed_data import seed_database  # noqa: E402
from app.services.auth import rate_limiter  # noqa: E402


def _make_pg_schema() -> tuple[object, Session, callable]:
    db_url = os.environ["DATABASE_URL"]
    schema = f"full_int_{uuid4().hex[:10]}"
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

    return engine, session, cleanup


def _login(client: TestClient, identifier: str, password: str = "Ford@2026!") -> dict[str, str]:
    rate_limiter.reset()
    r = client.post("/api/auth/login", json={"identifier": identifier, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_seven_roles_and_17_step_workflow_with_ai_analysis() -> None:
    engine, session, cleanup = _make_pg_schema()
    seed_database(session)
    if session.scalar(select(ServiceType).where(ServiceType.category == "BOTH")) is None:
        session.add(ServiceType(name="General plus Repair", category="BOTH"))
        session.commit()
    app.dependency_overrides[get_session] = lambda: session
    client = TestClient(app)

    try:
        # 7-role authentication & /api/auth/me check
        admin_h = _login(client, "admin@metroford.com")
        desk_h = _login(client, "desk@metroford.com")
        sm_h = _login(client, "manager@metroford.com")
        inv_h = _login(client, "inventory@metroford.com")

        gs_tech = session.scalar(select(User).where(User.role == "TECHNICIAN", User.role_group == "GENERAL"))
        rep_tech = next(
            u for u in session.scalars(select(User).where(User.role == "TECHNICIAN", User.role_group == "REPAIR")).all()
            if "brakes" in (u.skills or [])
        )
        gs_h = _login(client, gs_tech.email)
        rep_h = _login(client, rep_tech.email)
        other_cust_h = _login(client, "aarav.sharma@example.com")

        for h, expected_role in (
            (admin_h, "ADMIN"),
            (desk_h, "SERVICE_DESK"),
            (sm_h, "SERVICE_MANAGER"),
            (inv_h, "INVENTORY_MANAGER"),
            (gs_h, "TECHNICIAN"),
            (rep_h, "TECHNICIAN"),
            (other_cust_h, "CUSTOMER"),
        ):
            me = client.get("/api/auth/me", headers=h)
            assert me.status_code == 200
            assert me.json()["data"]["user"]["roles"][0]["code"] == expected_role

        # 1. Service Desk registers customer and vehicle
        email = f"full17.{uuid4().hex[:6]}@example.com"
        cust_id = client.post(
            "/api/dealer/customers",
            headers=desk_h,
            json={"fullName": "Neha Kapoor", "phone": f"96600{uuid4().hex[:5]}", "email": email, "address": "10 Park St"},
        ).json()["data"]["id"]
        model = session.scalar(select(VehicleModel))
        veh_id = client.post(
            "/api/dealer/vehicles",
            headers=desk_h,
            json={
                "customerId": cust_id,
                "modelId": str(model.id),
                "registrationNumber": f"KA09FT{uuid4().hex[:4].upper()}",
                "vin": f"1FTFW1E89FT{uuid4().hex[:6].upper()}",
                "year": 2024,
                "color": "Oxford White",
                "odometerKm": 25000,
            },
        ).json()["data"]["id"]

        # 2. Customer logs in and books General Service
        cust_h = _login(client, email, "FordCustomer#2026")
        gs_st = session.scalar(select(ServiceType).where(ServiceType.category == "SERVICE"))
        today = date.today()
        tomorrow = today + timedelta(days=1)
        booking_id = client.post(
            "/api/bookings",
            headers=cust_h,
            json={
                "vehicle_id": veh_id,
                "service_type_id": str(gs_st.id),
                "booking_date": f"{today.isoformat()}T10:00:00",
                "customer_concern": "Annual oil change + brake vibration",
                "duration_days": 1,
                "source": "CUSTOMER",
            },
        ).json()["id"]

        # Other customer cannot view this customer's booking
        assert client.get(f"/api/bookings/{booking_id}", headers=other_cust_h).status_code == 403

        # 3. Service Desk checks in vehicle
        sr_id = client.post(
            "/api/workshop/services/check-in",
            headers=desk_h,
            json={"booking_id": booking_id, "service_type": "GENERAL", "odometer": 25100, "concern": "Brake vibration"},
        ).json()["data"]["id"]

        # 4. Service Manager performs workshop inspection
        assert client.post(
            f"/api/workshop/services/{sr_id}/inspections",
            headers=sm_h,
            json={
                "physicalFindings": "Front brake pads worn",
                "diagnosticObservations": "Vibration on braking",
                "repairCategoryId": "brakes",
                "estimatedDays": 2,
                "recommendedPartIds": [],
            },
        ).status_code == 201

        # 5. AI analysis generates repair recommendations
        ai_res = client.post(f"/api/workshop/services/{sr_id}/ai-repair-analysis", headers=sm_h)
        assert ai_res.status_code == 200, ai_res.text
        assert "proposedRepairActions" in ai_res.json()["data"]

        # 6. Service Manager creates a repair proposal
        prop_id = client.post(
            f"/api/workshop/services/{sr_id}/repair-plan/revise",
            headers=sm_h,
            json={
                "items": [{"description": "Replace front brake pads", "category": "brakes", "estimated_cost": 3500}],
                "estimated_days": 2,
                "estimated_total": 3500,
            },
        ).json()["data"]["id"]

        # Admin cannot bypass customer approval
        assert client.post(
            f"/api/workshop/services/{sr_id}/repair-plan/review",
            headers=admin_h,
            json={"decision": "APPROVE"},
        ).status_code == 409

        # 7. Customer approves proposal
        assert client.post(f"/api/proposals/{prop_id}/decision", headers=cust_h, json={"decision": "APPROVED"}).status_code == 200

        # 8. Service Manager approves proposal
        assert client.post(f"/api/workshop/services/{sr_id}/repair-plan/review", headers=sm_h, json={"decision": "APPROVE"}).status_code == 200

        # 9. Service Manager converts to Service Plus
        assert client.post(
            f"/api/workshop/services/{sr_id}/convert",
            headers=sm_h,
            json={"start_date": tomorrow.isoformat()},
        ).status_code == 200

        # 10. Manager assigns qualified GS and Repair technicians
        gs_task_id = client.post(
            f"/api/workshop/services/{sr_id}/assign",
            headers=sm_h,
            json={"technician_user_id": str(gs_tech.id), "title": "General service", "required_skill": "general_service"},
        ).json()["data"]["id"]
        rep_task_id = client.post(
            f"/api/workshop/services/{sr_id}/assign",
            headers=sm_h,
            json={"technician_user_id": str(rep_tech.id), "title": "Replace front brake pads", "required_skill": "brakes"},
        ).json()["data"]["id"]

        # Technicians cannot see colleague's tasks
        assert client.patch(
            f"/api/workshop/tasks/{rep_task_id}/status",
            headers=gs_h,
            json={"status": "IN_PROGRESS"},
        ).status_code == 403

        # 11. Technicians complete checklists and submit GS work
        for item in session.scalars(select(ServiceChecklist).where(ServiceChecklist.service_order_id == sr_id)).all():
            assert client.patch(
                f"/api/workshop/services/{sr_id}/checklist/{item.id}",
                headers=gs_h,
                json={"status": "COMPLETED"},
            ).status_code == 200
        assert client.patch(
            f"/api/workshop/tasks/{gs_task_id}/status",
            headers=gs_h,
            json={"status": "PENDING_APPROVAL", "work_notes": "GS completed"},
        ).status_code == 200

        # 12. Technician requests required parts
        part = session.scalar(select(Part))
        stock_before = session.scalar(select(InventoryStock).where(InventoryStock.part_id == part.id)).on_hand_qty
        req_id = client.post(
            "/api/inventory/parts-requests",
            headers=rep_h,
            json={"part_id": str(part.id), "service_order_id": sr_id, "task_id": rep_task_id, "quantity": 1},
        ).json()["data"]["id"]

        # 13. Inventory Manager approves parts request (Inventory Manager cannot approve technician work)
        assert client.post(f"/api/workshop/tasks/{gs_task_id}/review", headers=inv_h, json={"decision": "APPROVE"}).status_code == 403
        assert client.post(f"/api/inventory/parts-requests/{req_id}/review", headers=inv_h, json={"decision": "APPROVE"}).status_code == 200

        # 14. Technician records parts consumption & submits work
        assert client.post(
            f"/api/workshop/tasks/{rep_task_id}/parts-consume",
            headers=rep_h,
            json={"part_id": str(part.id), "quantity": 1, "action_type": "REPLACED", "idempotency_key": f"full17-{uuid4().hex[:8]}"},
        ).status_code == 200
        assert client.patch(
            f"/api/workshop/tasks/{rep_task_id}/status",
            headers=rep_h,
            json={"status": "PENDING_APPROVAL", "work_notes": "Pads replaced"},
        ).status_code == 200

        # 15. Service Manager reviews and approves technician work
        assert client.post(f"/api/workshop/tasks/{gs_task_id}/review", headers=sm_h, json={"decision": "APPROVE"}).status_code == 200
        assert client.post(f"/api/workshop/tasks/{rep_task_id}/review", headers=sm_h, json={"decision": "APPROVE"}).status_code == 200

        # 16. Service Manager completes service
        assert client.post(
            f"/api/workshop/services/{sr_id}/complete",
            headers=sm_h,
            json={"work_summary": "All GS and brake work completed."},
        ).status_code == 200

        # 17. Customer sees final service history + stock deducted once in DB
        hist = client.get("/api/customers/me/history", headers=cust_h).json()
        assert any(h["booking_id"] == booking_id and h["service_order_status"] == "COMPLETED" for h in hist)
        session.expire_all()
        stock_after = session.scalar(select(InventoryStock).where(InventoryStock.part_id == part.id)).on_hand_qty
        assert stock_after == stock_before - 1
    finally:
        app.dependency_overrides.clear()
        cleanup()


def test_postgresql_concurrency_bookings_assignments_stock_and_last_admin() -> None:
    engine, session, cleanup = _make_pg_schema()
    seed_database(session)
    settings = get_settings()
    secret = settings.jwt_secret_key.get_secret_value()

    def token_for(sub, role: str) -> dict[str, str]:
        tok = create_access_token(subject=sub, role=role, secret_key=secret, algorithm=settings.jwt_algorithm, expires_minutes=30)
        return {"Authorization": f"Bearer {tok}"}

    try:
        sm = session.scalar(select(User).where(User.role == "SERVICE_MANAGER"))
        admin = session.scalar(select(User).where(User.role == "ADMIN"))
        desk = session.scalar(select(User).where(User.role == "SERVICE_DESK"))
        gs_tech = session.scalar(select(User).where(User.role == "TECHNICIAN", User.role_group == "GENERAL"))
        rep_st = session.scalar(select(ServiceType).where(ServiceType.category == "REPAIR"))
        gs_st = session.scalar(select(ServiceType).where(ServiceType.category == "SERVICE"))
        vehicles = session.scalars(select(Vehicle)).all()
        part = session.scalar(select(Part))
        stock_before = session.scalar(select(InventoryStock).where(InventoryStock.part_id == part.id)).on_hand_qty

        # Prepare 2 checked-in GS orders for concurrent technician assignment test
        so_ids = []
        target_day = date.today() + timedelta(days=2)
        for idx in range(2):
            v = vehicles[idx]
            bk = Booking(
                customer_id=v.customer_id,
                vehicle_id=v.id,
                service_type_id=gs_st.id,
                booking_date=datetime.combine(target_day, datetime.min.time()).replace(hour=10),
                customer_concern="Concurrent test",
                status="CHECKED_IN",
                duration_days=1,
                source="STAFF",
                booking_number=f"BK-CONC-{idx}",
            )
            session.add(bk)
            session.flush()
            so = ServiceOrder(
                booking_id=bk.id,
                odometer=10000,
                concern="Concurrent test",
                service_type="GENERAL",
                status="CHECKED_IN",
                repair_plan_status="NOT_REQUIRED",
                check_in_at=datetime.now(),
            )
            session.add(so)
            session.flush()
            so_ids.append(str(so.id))
        session.commit()

        def make_thread_client():
            def _dep():
                with Session(engine) as s:
                    yield s
            app.dependency_overrides[get_session] = _dep
            return TestClient(app)

        # A. Concurrent Repair bookings (7 threads racing for 5 Repair slots)
        b_barrier = Barrier(7)
        repair_day = (date.today() + timedelta(days=3)).isoformat()

        def book_repair(i: int) -> int:
            c = make_thread_client()
            v = vehicles[5 + i]
            b_barrier.wait()
            r = c.post(
                "/api/bookings",
                headers=token_for(desk.id, "SERVICE_DESK"),
                json={
                    "customer_id": str(v.customer_id),
                    "vehicle_id": str(v.id),
                    "service_type_id": str(rep_st.id),
                    "booking_date": f"{repair_day}T10:00:00",
                    "customer_concern": f"Concurrent repair {i}",
                    "duration_days": 1,
                    "source": "STAFF",
                },
            )
            return r.status_code

        with ThreadPoolExecutor(max_workers=7) as ex:
            booking_codes = list(ex.map(book_repair, range(7)))
        assert booking_codes.count(201) == 5
        assert booking_codes.count(409) == 2

        # B. Concurrent technician assignment for same day on 2 different vehicles
        a_barrier = Barrier(2)

        def assign_same_tech(idx: int) -> int:
            c = make_thread_client()
            a_barrier.wait()
            r = c.post(
                f"/api/workshop/services/{so_ids[idx]}/assign",
                headers=token_for(sm.id, "SERVICE_MANAGER"),
                json={"technician_user_id": str(gs_tech.id), "title": "GS work", "required_skill": "general_service"},
            )
            return r.status_code

        with ThreadPoolExecutor(max_workers=2) as ex:
            assign_codes = list(ex.map(assign_same_tech, range(2)))
        assert sorted(assign_codes) == [201, 409]

        # C. Concurrent idempotent stock consumption (2 threads with same idempotency_key)
        task_id = session.execute(text("SELECT id FROM service_tasks LIMIT 1")).scalar_one()
        idem_key = f"conc-idem-{uuid4().hex[:8]}"
        s_barrier = Barrier(2)

        def consume_once(_: int) -> int:
            c = make_thread_client()
            s_barrier.wait()
            r = c.post(
                f"/api/workshop/tasks/{task_id}/parts-consume",
                headers=token_for(gs_tech.id, "TECHNICIAN"),
                json={"part_id": str(part.id), "quantity": 1, "action_type": "REPLACED", "idempotency_key": idem_key},
            )
            return r.status_code

        with ThreadPoolExecutor(max_workers=2) as ex:
            consume_codes = list(ex.map(consume_once, range(2)))
        assert consume_codes.count(200) == 2
        session.expire_all()
        assert session.scalar(select(InventoryStock).where(InventoryStock.part_id == part.id)).on_hand_qty == stock_before - 1

        # D. Concurrent last-admin protection (create 2nd admin, then 2 threads try to demote 1st admin)
        second_admin = User(
            name="Second Admin",
            email=f"admin2.{uuid4().hex[:6]}@metroford.com",
            username=f"admin2_{uuid4().hex[:6]}",
            password_hash="hash",
            role="ADMIN",
            is_active=True,
        )
        session.add(second_admin)
        session.commit()
        # Demote 1st admin once -> succeeds (1 admin left), then 2 concurrent attempts to demote 2nd admin -> both fail!
        c_admin = make_thread_client()
        assert c_admin.put(
            f"/api/admin/users/{admin.id}/roles",
            headers=token_for(second_admin.id, "ADMIN"),
            json={"roleId": "role_service_desk", "reason": "Test"},
        ).status_code == 200

        # Now second_admin is the last active admin; create a 3rd admin to test 2 concurrent demotions of both?
        # Even simpler: verify another admin cannot deactivate/demote the last active admin under concurrency:
        admin3 = User(
            name="Third Admin",
            email=f"admin3.{uuid4().hex[:6]}@metroford.com",
            username=f"admin3_{uuid4().hex[:6]}",
            password_hash="hash",
            role="ADMIN",
            is_active=True,
        )
        session.add(admin3)
        session.commit()
        adm_barrier = Barrier(2)

        def demote_both(target_id) -> int:
            c = make_thread_client()
            actor_id = admin3.id if target_id == second_admin.id else second_admin.id
            adm_barrier.wait()
            return c.put(
                f"/api/admin/users/{target_id}/roles",
                headers=token_for(actor_id, "ADMIN"),
                json={"roleId": "role_service_desk", "reason": "Concurrent demote"},
            ).status_code

        with ThreadPoolExecutor(max_workers=2) as ex:
            adm_codes = list(ex.map(demote_both, [second_admin.id, admin3.id]))
        assert sorted(adm_codes) == [200, 409]

        # E. Concurrent last-admin deactivation protection
        remaining_admin = second_admin if second_admin.role == "ADMIN" else admin3
        session.expire_all()
        remaining_admin = session.scalar(select(User).where(User.role == "ADMIN", User.is_active.is_(True)))
        admin4 = User(
            name="Fourth Admin",
            email=f"admin4.{uuid4().hex[:6]}@metroford.com",
            username=f"admin4_{uuid4().hex[:6]}",
            password_hash="hash",
            role="ADMIN",
            is_active=True,
        )
        session.add(admin4)
        session.commit()
        deact_barrier = Barrier(2)

        def deactivate_both(target_id) -> int:
            c = make_thread_client()
            actor_id = admin4.id if target_id == remaining_admin.id else remaining_admin.id
            deact_barrier.wait()
            return c.patch(
                f"/api/admin/users/{target_id}/status",
                headers=token_for(actor_id, "ADMIN"),
                json={"status": "INACTIVE"},
            ).status_code

        with ThreadPoolExecutor(max_workers=2) as ex:
            deact_codes = list(ex.map(deactivate_both, [remaining_admin.id, admin4.id]))
        assert sorted(deact_codes) == [200, 409]
        session.expire_all()
        active_admins = session.scalars(select(User).where(User.role == "ADMIN", User.is_active.is_(True))).all()
        assert len(active_admins) == 1
    finally:
        app.dependency_overrides.clear()
        cleanup()
