"""Conversion integration tests against an explicitly isolated PostgreSQL database."""

import os
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.core.security import create_access_token
from app.db.models import (
    Base, Booking, BookingAllocation, Customer, Inspection, Part, RepairProposal, ServiceOrder,
    ServiceTask, ServiceType, User, Vehicle, VehicleModel,
)
from app.db.session import get_session
from app.main import app


TEST_URL = "postgresql+psycopg://portal_test@127.0.0.1:47931/conversion_tests"
pytestmark = pytest.mark.skipif(
    os.environ.get("PORTAL_CONVERSION_TEST_URL") != TEST_URL,
    reason="Requires the explicitly isolated conversion PostgreSQL test database.",
)


@pytest.fixture
def context():
    schema = f"conversion_{uuid4().hex}"
    admin = create_engine(TEST_URL)
    with admin.begin() as connection:
        connection.execute(text(f'CREATE SCHEMA "{schema}"'))
    engine = create_engine(TEST_URL, connect_args={"options": f"-csearch_path={schema}"})
    Base.metadata.create_all(engine)

    def session_dependency():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_session] = session_dependency
    with Session(engine) as session:
        session.add_all([
            ServiceType(name="General", category="SERVICE"),
            ServiceType(name="Repair", category="REPAIR"),
            ServiceType(name="General plus Repair", category="BOTH"),
            VehicleModel(model_name="Test model", fuel_type="petrol"),
            Part(part_number="TEST-BRAKE", name="Test brake pads", unit_price=50),
        ])
        for role, group, skills in [
            ("SERVICE_MANAGER", None, None),
            ("SERVICE_DESK", None, None),
            ("TECHNICIAN", "REPAIR", ["brakes"]),
            ("TECHNICIAN", "GENERAL", ["general_service"]),
        ]:
            session.add(User(name=role, email=f"{uuid4().hex}@example.test",
                             password_hash="unused", role=role, role_group=group,
                             skills=skills, is_active=True))
        session.commit()
        actors = session.scalars(select(User)).all()
        ids = {(u.role, u.role_group): u.id for u in actors}

    secret = get_settings().jwt_secret_key.get_secret_value()

    def headers(role, group=None, subject=None):
        token = create_access_token(subject or ids[(role, group)], role, secret)
        return {"Authorization": f"Bearer {token}"}

    def make_order(manager_status="APPROVED", customer_status="APPROVED", duration=2):
        with Session(engine) as session:
            suffix = uuid4().hex
            customer = Customer(name="Test customer", email=f"{suffix}@example.test", password_hash="unused")
            model = session.scalar(select(VehicleModel))
            general = session.scalar(select(ServiceType).where(ServiceType.category == "SERVICE"))
            session.add(customer)
            session.flush()
            vehicle = Vehicle(customer_id=customer.id, vehicle_model_id=model.id, registration_number=suffix[:24])
            session.add(vehicle)
            session.flush()
            booking = Booking(customer_id=customer.id, vehicle_id=vehicle.id,
                              service_type_id=general.id, booking_date=datetime.now(),
                              status="CHECKED_IN", duration_days=1)
            session.add(booking)
            session.flush()
            order = ServiceOrder(booking_id=booking.id, odometer=1, status="CHECKED_IN",
                                 check_in_at=datetime.now(), service_type="GENERAL",
                                 repair_plan_status="APPROVED" if manager_status == "APPROVED" else "PENDING_APPROVAL")
            session.add(order)
            session.flush()
            proposal = RepairProposal(service_order_id=order.id, revision_no=1,
                                      items=[{"description": "Brake repair", "category": "brakes"}],
                                      estimated_total=100, estimated_days=duration,
                                      manager_status=manager_status, customer_status=customer_status)
            manager_id = ids[("SERVICE_MANAGER", None)]
            session.add_all([
                proposal,
                Inspection(service_order_id=order.id, technician_user_id=manager_id,
                           odometer_reading=1, inspection_status="RECORDED"),
                BookingAllocation(booking_id=booking.id, allocation_date=date.today(), service_category="GENERAL"),
            ])
            session.commit()
            return order.id, booking.id, proposal.id, customer.id

    yield engine, TestClient(app), headers, make_order
    app.dependency_overrides.clear()
    engine.dispose()
    with admin.begin() as connection:
        connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
    admin.dispose()


def _convert(client, headers, order_id, start):
    return client.post(f"/api/workshop/services/{order_id}/convert",
                       headers=headers, json={"start_date": start.isoformat()})


def _allocations(engine, booking_id):
    with Session(engine) as session:
        return [(a.allocation_date, a.service_category) for a in session.scalars(
            select(BookingAllocation).where(BookingAllocation.booking_id == booking_id)
        ).all()]


def test_customer_then_manager_approval_and_successful_conversion(context):
    engine, client, headers, make_order = context
    order_id, booking_id, _, customer_id = make_order("PENDING", "PENDING", 3)
    manager = headers("SERVICE_MANAGER")
    start = date.today() + timedelta(days=7)
    assert client.post(f"/api/workshop/services/{order_id}/inspections", headers=manager,
                       json={"physicalFindings": "Brake wear", "estimatedDays": 3}).status_code == 201
    with Session(engine) as session:
        part_id = session.scalar(select(Part.id).where(Part.part_number == "TEST-BRAKE"))
    proposal_response = client.post(f"/api/workshop/services/{order_id}/repair-plan/revise", headers=manager,
                                    json={"items": [{"description": "Brake repair", "category": "brakes",
                                                     "suggested_part_ids": [str(part_id)]}],
                                          "estimated_days": 3, "estimated_total": 100})
    assert proposal_response.status_code == 201
    proposal_id = proposal_response.json()["data"]["id"]
    customer_workspace = client.get("/api/dealer/workspace", headers=headers("CUSTOMER", subject=customer_id))
    displayed = next(item for item in customer_workspace.json()["data"]["proposals"] if item["id"] == proposal_id)
    assert displayed["suggested_parts"] == ["Test brake pads"]
    assert displayed["estimated_total"] == 100
    with Session(engine) as session:
        general_task = ServiceTask(
            service_order_id=order_id, description="General work", task_type="GENERAL",
            required_skill="general_service", assigned_user_id=_actor_id(engine, "TECHNICIAN", "GENERAL"),
            status="ASSIGNED",
        )
        session.add(general_task)
        session.commit()
        general_task_id = general_task.id
    assert _convert(client, manager, order_id, start).status_code == 409
    assert client.post(f"/api/workshop/services/{order_id}/repair-plan/review",
                       headers=manager, json={"decision": "APPROVE"}).status_code == 409
    assert client.post(f"/api/proposals/{proposal_id}/decision",
                       headers=headers("CUSTOMER", subject=customer_id),
                       json={"decision": "APPROVED"}).status_code == 200
    assert client.post(f"/api/workshop/services/{order_id}/repair-plan/review",
                       headers=manager, json={"decision": "APPROVE"}).status_code == 200
    availability = client.get(f"/api/workshop/services/{order_id}/conversion-capacity",
                              headers=manager, params={"start_date": start.isoformat()})
    assert availability.status_code == 200
    assert [day["available"] for day in availability.json()["data"]] == [5, 5, 5]
    assert _convert(client, manager, order_id, start).status_code == 200
    assert set(_allocations(engine, booking_id)) == {
        (date.today(), "GENERAL"), (start, "REPAIR"),
        (start + timedelta(days=1), "REPAIR"), (start + timedelta(days=2), "REPAIR"),
    }
    original_day = client.get("/api/bookings/capacity", params={"booking_date": date.today().isoformat()})
    repair_day = client.get("/api/bookings/capacity", params={"booking_date": start.isoformat()})
    assert original_day.json()["general_service_available"] == 19
    assert repair_day.json()["repair_available"] == 4
    with Session(engine) as session:
        booking = session.get(Booking, booking_id)
        assert session.get(ServiceType, booking.service_type_id).category == "BOTH"
        assert booking.duration_days == 3
        assert session.get(ServiceOrder, order_id).service_type == "BOTH"
    assert _convert(client, manager, order_id, start).status_code == 409
    assigned = client.post(f"/api/workshop/services/{order_id}/assign", headers=manager, json={
        "technician_user_id": str(_actor_id(engine, "TECHNICIAN", "REPAIR")),
        "title": "Brake repair", "required_skill": "brakes",
    })
    assert assigned.status_code == 201
    technician_workspace = client.get("/api/dealer/workspace", headers=headers("TECHNICIAN", "REPAIR"))
    assert technician_workspace.status_code == 200
    assert any(task["id"] == assigned.json()["data"]["id"]
               for task in technician_workspace.json()["data"]["serviceTasks"])
    general_workspace = client.get("/api/dealer/workspace", headers=headers("TECHNICIAN", "GENERAL"))
    assert [task["id"] for task in general_workspace.json()["data"]["serviceTasks"]] == [str(general_task_id)]
    repair_task_id = assigned.json()["data"]["id"]
    assert client.patch(f"/api/workshop/tasks/{repair_task_id}/status",
                        headers=headers("TECHNICIAN", "GENERAL"),
                        json={"status": "PENDING_APPROVAL"}).status_code == 403
    for task_id, group in [(general_task_id, "GENERAL"), (repair_task_id, "REPAIR")]:
        assert client.patch(f"/api/workshop/tasks/{task_id}/status",
                            headers=headers("TECHNICIAN", group),
                            json={"status": "PENDING_APPROVAL"}).status_code == 200
        assert client.post(f"/api/workshop/tasks/{task_id}/review",
                           headers=manager, json={"decision": "APPROVE"}).status_code == 200
    assert client.post(f"/api/workshop/services/{order_id}/complete", headers=manager, json={}).status_code == 200


def _actor_id(engine, role, group):
    with Session(engine) as session:
        return session.scalar(select(User.id).where(User.role == role, User.role_group == group))


@pytest.mark.parametrize("manager_status,customer_status", [
    ("APPROVED", "PENDING"), ("PENDING", "APPROVED"),
])
def test_missing_approval_leaves_booking_unchanged(context, manager_status, customer_status):
    engine, client, headers, make_order = context
    order_id, booking_id, _, _ = make_order(manager_status, customer_status)
    start = date.today() + timedelta(days=7)
    assert _convert(client, headers("SERVICE_MANAGER"), order_id, start).status_code == 409
    assert _allocations(engine, booking_id) == [(date.today(), "GENERAL")]
    with Session(engine) as session:
        booking = session.get(Booking, booking_id)
        assert session.get(ServiceType, booking.service_type_id).category == "SERVICE"
        assert booking.duration_days == 1


@pytest.mark.parametrize("offset", [0, 1])
def test_full_capacity_does_not_create_partial_allocations(context, offset):
    engine, client, headers, make_order = context
    order_id, booking_id, _, _ = make_order()
    start = date.today() + timedelta(days=7)
    with Session(engine) as session:
        for _ in range(5):
            _, other_booking, _, _ = make_order()
            session.add(BookingAllocation(booking_id=other_booking, allocation_date=start + timedelta(days=offset),
                                          service_category="REPAIR"))
        session.commit()
    response = _convert(client, headers("SERVICE_MANAGER"), order_id, start)
    assert response.status_code == 409
    assert (start + timedelta(days=offset)).isoformat() in response.json()["error"]["message"]
    assert _allocations(engine, booking_id) == [(date.today(), "GENERAL")]
    with Session(engine) as session:
        booking = session.get(Booking, booking_id)
        assert booking.duration_days == 1
        assert session.get(ServiceType, booking.service_type_id).category == "SERVICE"


@pytest.mark.parametrize("role,group", [("SERVICE_DESK", None), ("TECHNICIAN", "REPAIR")])
def test_conversion_denied_for_other_roles(context, role, group):
    engine, client, headers, make_order = context
    order_id, booking_id, _, _ = make_order()
    assert _convert(client, headers(role, group), order_id, date.today()).status_code == 403
    assert _allocations(engine, booking_id) == [(date.today(), "GENERAL")]


def test_concurrent_conversions_never_exceed_capacity(context):
    engine, client, headers, make_order = context
    orders = [make_order() for _ in range(6)]
    start = date.today() + timedelta(days=7)
    barrier = Barrier(len(orders))
    manager_headers = headers("SERVICE_MANAGER")

    def run(order):
        barrier.wait(timeout=15)
        return _convert(client, manager_headers, order[0], start).status_code

    with ThreadPoolExecutor(max_workers=len(orders)) as executor:
        results = list(executor.map(run, orders))
    assert sorted(results) == [200, 200, 200, 200, 200, 409]
    with Session(engine) as session:
        for offset in range(2):
            count = session.scalar(select(func.count(BookingAllocation.id)).where(
                BookingAllocation.allocation_date == start + timedelta(days=offset),
                BookingAllocation.service_category == "REPAIR",
            ))
            assert count == 5
    assert sorted(len(_allocations(engine, order[1])) for order in orders) == [1, 3, 3, 3, 3, 3]


def test_database_failure_rolls_back_booking_and_all_allocations(context):
    engine, client, headers, make_order = context
    order_id, booking_id, _, _ = make_order()
    start = date.today() + timedelta(days=7)
    fail_date = (start + timedelta(days=1)).isoformat()
    with engine.begin() as connection:
        connection.execute(text(f"""
            CREATE FUNCTION reject_test_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
              IF NEW.service_category = 'REPAIR' AND NEW.allocation_date = DATE '{fail_date}' THEN
                RAISE EXCEPTION 'injected allocation failure';
              END IF;
              RETURN NEW;
            END $$;
        """))
        connection.execute(text("""
            CREATE TRIGGER reject_test_allocation BEFORE INSERT ON booking_allocations
            FOR EACH ROW EXECUTE FUNCTION reject_test_allocation()
        """))
    with pytest.raises(DBAPIError):
        _convert(client, headers("SERVICE_MANAGER"), order_id, start)
    assert _allocations(engine, booking_id) == [(date.today(), "GENERAL")]
    with Session(engine) as session:
        booking = session.get(Booking, booking_id)
        assert session.get(ServiceType, booking.service_type_id).category == "SERVICE"
        assert booking.duration_days == 1
        assert session.get(ServiceOrder, order_id).service_type == "GENERAL"


def test_service_plus_cannot_be_booked_without_conversion(context):
    engine, client, headers, make_order = context
    _, booking_id, _, customer_id = make_order()
    with Session(engine) as session:
        booking = session.get(Booking, booking_id)
        plus_type = session.scalar(select(ServiceType).where(ServiceType.category == "BOTH"))
        payload = {
            "vehicle_id": str(booking.vehicle_id),
            "service_type_id": str(plus_type.id),
            "booking_date": datetime.now().isoformat(),
            "duration_days": 2,
        }
    response = client.post("/api/bookings", headers=headers("CUSTOMER", subject=customer_id), json=payload)
    assert response.status_code == 422


def test_customer_rejection_and_cross_customer_access(context):
    engine, client, headers, make_order = context
    order_id, booking_id, proposal_id, customer_id = make_order("PENDING", "PENDING")
    _, _, _, other_customer_id = make_order("PENDING", "PENDING")
    decision_url = f"/api/proposals/{proposal_id}/decision"
    assert client.post(decision_url, headers=headers("CUSTOMER", subject=other_customer_id),
                       json={"decision": "APPROVED"}).status_code == 403
    assert client.post(decision_url, headers=headers("CUSTOMER", subject=customer_id),
                       json={"decision": "REJECTED"}).status_code == 200
    assert client.post(decision_url, headers=headers("CUSTOMER", subject=customer_id),
                       json={"decision": "APPROVED"}).status_code == 409
    manager = headers("SERVICE_MANAGER")
    assert client.post(f"/api/workshop/services/{order_id}/repair-plan/review",
                       headers=manager, json={"decision": "APPROVE"}).status_code == 409
    assert _convert(client, manager, order_id, date.today()).status_code == 409
    assert _allocations(engine, booking_id) == [(date.today(), "GENERAL")]


def test_conversion_full_booking_to_service_history(context):
    engine, client, headers, make_order = context
    _, existing_booking_id, _, customer_id = make_order()
    with Session(engine) as session:
        existing = session.get(Booking, existing_booking_id)
        vehicle_id, service_type_id = existing.vehicle_id, existing.service_type_id
    customer = headers("CUSTOMER", subject=customer_id)
    manager = headers("SERVICE_MANAGER")
    booked_date = datetime.now() + timedelta(days=1)
    booking = client.post("/api/bookings", headers=customer, json={
        "vehicle_id": str(vehicle_id), "service_type_id": str(service_type_id),
        "booking_date": booked_date.isoformat(), "customer_concern": "Brakes",
    })
    assert booking.status_code == 201
    booking_id = booking.json()["id"]
    checkin = client.post("/api/workshop/services/check-in", headers=headers("SERVICE_DESK"),
                          json={"booking_id": booking_id})
    assert checkin.status_code == 201
    order_id = checkin.json()["data"]["id"]
    assert client.post(f"/api/workshop/services/{order_id}/inspections", headers=manager,
                       json={"physicalFindings": "Worn brakes", "repairCategoryId": "brakes",
                             "estimatedDays": 2}).status_code == 201
    general = client.post(f"/api/workshop/services/{order_id}/assign", headers=manager, json={
        "technician_user_id": str(_actor_id(engine, "TECHNICIAN", "GENERAL")),
        "title": "General Service", "required_skill": "general_service",
    })
    assert general.status_code == 201
    proposal = client.post(f"/api/workshop/services/{order_id}/repair-plan/revise", headers=manager,
                           json={"items": [{"description": "Brake repair", "category": "brakes"}],
                                 "estimated_days": 2, "estimated_total": 150})
    assert proposal.status_code == 201
    assert client.post(f"/api/proposals/{proposal.json()['data']['id']}/decision", headers=customer,
                       json={"decision": "APPROVED"}).status_code == 200
    assert client.post(f"/api/workshop/services/{order_id}/repair-plan/review", headers=manager,
                       json={"decision": "APPROVE"}).status_code == 200
    assert _convert(client, manager, order_id, booked_date.date()).status_code == 200
    repair = client.post(f"/api/workshop/services/{order_id}/assign", headers=manager, json={
        "technician_user_id": str(_actor_id(engine, "TECHNICIAN", "REPAIR")),
        "title": "Brake repair", "required_skill": "brakes",
    })
    assert repair.status_code == 201
    general_headers = headers("TECHNICIAN", "GENERAL")
    checklist = client.get(f"/api/workshop/services/{order_id}/checklist", headers=general_headers)
    assert checklist.status_code == 200
    for item in checklist.json()["data"]:
        assert client.patch(f"/api/workshop/services/{order_id}/checklist/{item['id']}",
                            headers=general_headers, json={"status": "COMPLETED"}).status_code == 200
    for task, technician in [(general, general_headers), (repair, headers("TECHNICIAN", "REPAIR"))]:
        task_id = task.json()["data"]["id"]
        assert client.patch(f"/api/workshop/tasks/{task_id}/status", headers=technician,
                            json={"status": "PENDING_APPROVAL", "work_notes": "Work completed"}).status_code == 200
        assert client.post(f"/api/workshop/tasks/{task_id}/review", headers=manager,
                           json={"decision": "APPROVE"}).status_code == 200
    assert client.post(f"/api/workshop/services/{order_id}/complete", headers=manager,
                       json={"work_summary": "General service and repair completed"}).status_code == 200
    history = client.get("/api/customers/me/history", headers=customer)
    assert history.status_code == 200
    assert any(item["booking_id"] == booking_id and item["service_order_status"] == "COMPLETED"
               for item in history.json())
