"""Comprehensive MVP Unification, Business Rules, RBAC, Seed, and E2E Tests."""

from datetime import date, datetime, timedelta
from decimal import Decimal
import os
from uuid import uuid4

from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import ColumnDefault, create_engine, event, select
from sqlalchemy.dialects.postgresql import JSONB, UUID as PG_UUID
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://postgres:postgres@localhost:5432/metro_ford")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key-for-mvp-unification-32-chars")

from app.config import Settings  # noqa: E402
from app.core.permissions import get_current_actor  # noqa: E402
from app.db.models import Base, Booking, Customer, ServiceType, User, Vehicle, VehicleModel  # noqa: E402
from app.db.session import get_session  # noqa: E402
from app.main import app  # noqa: E402
from app.repositories.booking import BookingRepository  # noqa: E402
from app.repositories.vehicle import VehicleRepository  # noqa: E402
from app.seed.seed_data import seed_database  # noqa: E402
from app.services.booking import BookingService  # noqa: E402
from app.agents.booking_agent import BookingAgent  # noqa: E402


# Enable SQLite in-memory testing for PostgreSQL JSONB/UUID DDL
@compiles(JSONB, "sqlite")
def _compile_jsonb_sqlite(_element, _compiler, **_kw):
    return "JSON"


@compiles(PG_UUID, "sqlite")
def _compile_uuid_sqlite(_element, _compiler, **_kw):
    return "CHAR(36)"


def _make_sqlite_session() -> Session:
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_conn, _conn_rec):
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    # Strip PostgreSQL server_default nextval() for SQLite unit DB creation
    for table in Base.metadata.tables.values():
        for col in table.columns:
            if col.server_default is not None and "nextval" in str(col.server_default.arg):
                col.server_default = None
                if col.name == "display_code":
                    col.default = ColumnDefault(lambda _ctx: f"CODE-{uuid4().hex[:6].upper()}")

    Base.metadata.create_all(engine)
    return Session(engine)


def test_seed_idempotency_and_mvp_counts() -> None:
    session = _make_sqlite_session()
    s1 = seed_database(session)
    s2 = seed_database(session)

    assert s1 == s2
    assert session.query(VehicleModel).count() == 5
    assert session.query(Customer).count() == 30
    assert session.query(Vehicle).count() == 30

    techs = session.scalars(select(User).where(User.role == "TECHNICIAN")).all()
    assert len(techs) == 10
    assert sum(1 for t in techs if t.role_group == "GENERAL") == 5
    assert sum(1 for t in techs if t.role_group == "REPAIR") == 5


def test_booking_window_capacity_and_multiday_repair() -> None:
    session = _make_sqlite_session()
    seed_database(session)

    cust = session.scalars(select(Customer)).first()
    veh = session.scalars(select(Vehicle).where(Vehicle.customer_id == cust.id)).first()
    gs_type = session.scalar(select(ServiceType).where(ServiceType.category == "SERVICE"))
    rep_type = session.scalar(select(ServiceType).where(ServiceType.category == "REPAIR"))

    svc = BookingService(
        BookingRepository(session),
        VehicleRepository(session),
        gs_capacity=20,
        repair_capacity=5,
        booking_window_days=3,
    )

    # Past date rejected (422)
    try:
        svc.create_booking(
            customer_id=cust.id,
            vehicle_id=veh.id,
            service_type_id=gs_type.id,
            booking_date=datetime.now() - timedelta(days=1),
            customer_concern="Past",
        )
        raise AssertionError("Past date should be rejected")
    except HTTPException as exc:
        assert exc.status_code == 422

    # > 3 days rejected (422)
    try:
        svc.create_booking(
            customer_id=cust.id,
            vehicle_id=veh.id,
            service_type_id=gs_type.id,
            booking_date=datetime.now() + timedelta(days=5),
            customer_concern="Too far",
        )
        raise AssertionError("Date beyond 3-day window should be rejected")
    except HTTPException as exc:
        assert exc.status_code == 422

    # Day +2: fill 20 GS slots across distinct vehicles, 21st rejected (409)
    all_vehicles = session.scalars(select(Vehicle)).all()
    assert len(all_vehicles) >= 22
    day2 = datetime.combine(date.today() + timedelta(days=2), datetime.min.time()).replace(hour=10)
    for i in range(20):
        v_i = all_vehicles[i]
        svc.create_booking(
            customer_id=v_i.customer_id,
            vehicle_id=v_i.id,
            service_type_id=gs_type.id,
            booking_date=day2,
            customer_concern=f"GS {i}",
        )
    try:
        v_20 = all_vehicles[20]
        svc.create_booking(
            customer_id=v_20.customer_id,
            vehicle_id=v_20.id,
            service_type_id=gs_type.id,
            booking_date=day2,
            customer_concern="GS 21",
        )
        raise AssertionError("21st GS booking should fail")
    except HTTPException as exc:
        assert exc.status_code == 409

    # Multi-day repair (2 days starting day +2) occupies both day+2 and day+3
    v_rep = all_vehicles[21]
    b_multi = svc.create_booking(
        customer_id=v_rep.customer_id,
        vehicle_id=v_rep.id,
        service_type_id=rep_type.id,
        booking_date=day2,
        customer_concern="2-day engine repair",
        duration_days=2,
    )
    assert b_multi.duration_days == 2
    cap_d2 = svc.get_daily_capacity(day2.date())
    cap_d3 = svc.get_daily_capacity((day2 + timedelta(days=1)).date())
    assert cap_d2["general_service_available"] == 0
    assert cap_d2["repair_available"] == 4
    assert cap_d3["repair_available"] == 4


def test_e2e_auth_workshop_inventory_staff_chat_and_demo_agent() -> None:
    session = _make_sqlite_session()
    seed_database(session)

    app.dependency_overrides[get_session] = lambda: session
    client = TestClient(app)

    try:
        # 1. Unauthenticated /api/dealer/workspace -> 401
        assert client.get("/api/dealer/workspace").status_code == 401

        # 2. Service Manager login
        login_res = client.post(
            "/api/auth/login",
            json={"identifier": "manager@metroford.com", "password": "Ford@2026!"},
        )
        assert login_res.status_code == 200
        sm_token = login_res.json()["access_token"]
        sm_headers = {"Authorization": f"Bearer {sm_token}"}

        # 3. /api/auth/me returns authenticated staff role
        me_res = client.get("/api/auth/me", headers=sm_headers)
        assert me_res.status_code == 200
        assert me_res.json()["data"]["user"]["roles"][0]["code"] == "SERVICE_MANAGER"

        # 4. Workspace loads 30 vehicles & 10 technicians
        ws_res = client.get("/api/dealer/workspace", headers=sm_headers)
        assert ws_res.status_code == 200
        ws = ws_res.json()["data"]
        assert len(ws["vehicles"]) == 30
        assert len(ws["technicians"]) == 10

        # 5. Internal staff chat persistence
        chat_post = client.post(
            "/api/staff-chat/messages",
            headers=sm_headers,
            json={"channel": "WORKSHOP_GENERAL", "message_text": "Brake pads ready in Bay 06"},
        )
        assert chat_post.status_code == 201
        chat_get = client.get("/api/staff-chat/messages", headers=sm_headers)
        assert any("Brake pads ready in Bay 06" in m["message_text"] for m in chat_get.json()["data"])

        # 6. AI BookingAgent DEMO MODE grounded in real DB
        cust = session.scalars(select(Customer)).first()
        agent = BookingAgent(
            session,
            Settings(database_url="postgresql+psycopg://postgres:postgres@localhost:5432/metro_ford"),
        )
        reply = agent.respond(customer_id=str(cust.id), message_text="Check availability")
        assert "[DEMO MODE" in reply
        assert "General Service" in reply
    finally:
        app.dependency_overrides.clear()
