from datetime import date, datetime
from uuid import UUID, uuid4

from fastapi.testclient import TestClient

from app.api.bookings import get_booking_service
from app.api.customers import get_current_customer
from app.api.vehicles import get_vehicle_service
from app.db.models import Booking, Customer, Vehicle
from app.main import app
from app.services.booking import BookingService
from app.services.vehicle import VehicleService


class InMemoryVehicleRepo:
    def __init__(self) -> None:
        self.by_id: dict[UUID, Vehicle] = {}

    def get_by_id(self, vehicle_id: UUID) -> Vehicle | None:
        return self.by_id.get(vehicle_id)

    def get_by_registration(self, registration_number: str) -> Vehicle | None:
        return next(
            (v for v in self.by_id.values() if v.registration_number == registration_number),
            None,
        )

    def list_by_customer(self, customer_id: UUID) -> list[Vehicle]:
        return [v for v in self.by_id.values() if v.customer_id == customer_id]

    def create(
        self,
        *,
        customer_id: UUID,
        vehicle_model_id: UUID,
        registration_number: str,
        manufacturing_year: int | None,
        vin: str | None,
    ) -> Vehicle:
        v = Vehicle(
            id=uuid4(),
            customer_id=customer_id,
            vehicle_model_id=vehicle_model_id,
            registration_number=registration_number,
            manufacturing_year=manufacturing_year,
            vin=vin,
        )
        self.by_id[v.id] = v
        return v

    def update(
        self,
        vehicle: Vehicle,
        *,
        registration_number: str | None = None,
        manufacturing_year: int | None = None,
        vin: str | None = None,
    ) -> Vehicle:
        if registration_number is not None:
            vehicle.registration_number = registration_number
        if manufacturing_year is not None:
            vehicle.manufacturing_year = manufacturing_year
        if vin is not None:
            vehicle.vin = vin
        return vehicle


class InMemoryBookingRepo:
    def __init__(self) -> None:
        self.by_id: dict[UUID, Booking] = {}

    def get_by_id(self, booking_id: UUID) -> Booking | None:
        return self.by_id.get(booking_id)

    def get_service_type(self, service_type_id: UUID) -> None:
        return None

    def has_service_order(self, booking_id: UUID) -> bool:
        return False

    def count_active_by_date_and_categories(
        self, target_date: date, categories: tuple[str, ...]
    ) -> int:
        return sum(
            1
            for b in self.by_id.values()
            if b.booking_date.date() == target_date and b.status != "CANCELLED"
        )

    def update_status(self, booking: Booking, status: str) -> Booking:
        booking.status = status
        return booking

    def update_booking_date(self, booking: Booking, booking_date: datetime) -> Booking:
        booking.booking_date = booking_date
        return booking

    def list_by_customer(self, customer_id: UUID) -> list[Booking]:
        return [b for b in self.by_id.values() if b.customer_id == customer_id]

    def create(
        self,
        *,
        customer_id: UUID,
        vehicle_id: UUID,
        service_type_id: UUID,
        booking_date: datetime,
        customer_concern: str | None,
        status: str = "CONFIRMED",
    ) -> Booking:
        b = Booking(
            id=uuid4(),
            customer_id=customer_id,
            vehicle_id=vehicle_id,
            service_type_id=service_type_id,
            booking_date=booking_date,
            customer_concern=customer_concern,
            status=status,
        )
        self.by_id[b.id] = b
        return b


def test_vehicle_and_booking_ownership_and_creation() -> None:
    c1 = Customer(id=uuid4(), name="Customer 1", email="c1@example.com", password_hash="x")
    c2 = Customer(id=uuid4(), name="Customer 2", email="c2@example.com", password_hash="x")
    vehicle_repo = InMemoryVehicleRepo()
    booking_repo = InMemoryBookingRepo()

    active_customer = c1
    app.dependency_overrides[get_current_customer] = lambda: active_customer
    app.dependency_overrides[get_vehicle_service] = lambda: VehicleService(vehicle_repo)
    app.dependency_overrides[get_booking_service] = lambda: BookingService(booking_repo, vehicle_repo)
    client = TestClient(app)

    try:
        model_id = uuid4()
        service_type_id = uuid4()

        # Customer 1 adds a vehicle
        v_resp = client.post(
            "/api/vehicles",
            json={
                "vehicle_model_id": str(model_id),
                "registration_number": "KA01AB1234",
                "manufacturing_year": 2023,
            },
        )
        assert v_resp.status_code == 201
        v_id = v_resp.json()["id"]

        # Duplicate registration rejected
        dup_v = client.post(
            "/api/vehicles",
            json={"vehicle_model_id": str(model_id), "registration_number": "KA01AB1234"},
        )
        assert dup_v.status_code == 409

        # Customer 1 creates a CONFIRMED booking for their vehicle
        b_resp = client.post(
            "/api/bookings",
            json={
                "vehicle_id": v_id,
                "service_type_id": str(service_type_id),
                "booking_date": "2026-12-26T10:00:00",
                "customer_concern": "Brake noise",
            },
        )
        assert b_resp.status_code == 201
        assert b_resp.json()["status"] == "CONFIRMED"
        b_id = b_resp.json()["id"]

        # Switch to Customer 2: cannot view or book Customer 1's vehicle
        active_customer = c2
        assert (
            client.post(
                "/api/bookings",
                json={
                    "vehicle_id": v_id,
                    "service_type_id": str(service_type_id),
                    "booking_date": "2026-12-26T11:00:00",
                },
            ).status_code
            == 403
        )
        assert client.get(f"/api/bookings/{b_id}").status_code == 403
    finally:
        app.dependency_overrides.clear()
