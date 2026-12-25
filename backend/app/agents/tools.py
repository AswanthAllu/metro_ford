from datetime import date, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.db.models import Booking, InventoryStock, Part, ServiceOrder, ServiceType, Vehicle
from app.repositories.booking import BookingRepository
from app.repositories.customer import CustomerRepository
from app.repositories.vehicle import VehicleRepository
from app.services.booking import BookingService
from app.services.vehicle import VehicleService


class BookingAgentTools:
    """Controlled backend tools exposed to the AI Booking Agent (Alex)."""

    def __init__(self, session: Session, settings: Settings) -> None:
        self._session = session
        self._settings = settings
        self._customer_repo = CustomerRepository(session)
        self._vehicle_repo = VehicleRepository(session)
        self._booking_repo = BookingRepository(session)
        self._vehicle_service = VehicleService(self._vehicle_repo)
        self._booking_service = BookingService(
            self._booking_repo,
            self._vehicle_repo,
            gs_capacity=settings.general_service_daily_capacity,
            repair_capacity=settings.repair_daily_capacity,
        )

    # ------------------------------------------------------------------
    # CUSTOMER AND VEHICLE
    # ------------------------------------------------------------------

    def get_authenticated_customer(self, customer_id: str) -> dict[str, Any] | None:
        customer = self._customer_repo.get_by_id(UUID(customer_id))
        if customer is None:
            return None
        return {"id": str(customer.id), "name": customer.name, "email": customer.email}

    def get_customer_vehicles(self, customer_id: str) -> list[dict[str, Any]]:
        vehicles = self._vehicle_service.list_for_customer(UUID(customer_id))
        return [
            {
                "id": str(v.id),
                "vehicle_model_id": str(v.vehicle_model_id),
                "registration_number": v.registration_number,
                "manufacturing_year": v.manufacturing_year,
            }
            for v in vehicles
        ]

    def get_vehicle_details(self, vehicle_id: str, customer_id: str) -> dict[str, Any] | None:
        v: Vehicle | None = self._vehicle_repo.get_by_id(UUID(vehicle_id))
        if v is None or str(v.customer_id) != customer_id:
            return None
        return {
            "id": str(v.id),
            "vehicle_model_id": str(v.vehicle_model_id),
            "registration_number": v.registration_number,
            "manufacturing_year": v.manufacturing_year,
            "vin": v.vin,
        }

    def register_customer_vehicle(
        self,
        customer_id: str,
        vehicle_model_id: str,
        registration_number: str,
        manufacturing_year: int | None = None,
        vin: str | None = None,
    ) -> dict[str, Any]:
        vehicle = self._vehicle_service.add_vehicle(
            customer_id=UUID(customer_id),
            vehicle_model_id=UUID(vehicle_model_id),
            registration_number=registration_number,
            manufacturing_year=manufacturing_year,
            vin=vin,
        )
        return {
            "id": str(vehicle.id),
            "vehicle_model_id": str(vehicle.vehicle_model_id),
            "registration_number": vehicle.registration_number,
            "manufacturing_year": vehicle.manufacturing_year,
        }

    # ------------------------------------------------------------------
    # BOOKING
    # ------------------------------------------------------------------

    def get_service_categories(self) -> list[dict[str, Any]]:
        rows = self._session.scalars(select(ServiceType)).all()
        return [
            {
                "id": str(st.id),
                "name": st.name,
                "category": st.category,
                "estimated_duration": st.estimated_duration,
            }
            for st in rows
        ]

    def check_booking_availability(self, booking_date: str) -> dict[str, int]:
        target = date.fromisoformat(booking_date[:10])
        return self._booking_service.get_daily_capacity(target)

    def get_alternative_dates(
        self, start_date: str, category: str = "SERVICE", window_days: int = 3
    ) -> list[str]:
        base = date.fromisoformat(start_date[:10])
        available: list[str] = []
        for offset in range(1, window_days + 1):
            candidate = base + timedelta(days=offset)
            cap = self._booking_service.get_daily_capacity(candidate)
            if category in ("SERVICE", "BOTH") and cap["general_service_available"] <= 0:
                continue
            if category in ("REPAIR", "BOTH") and cap["repair_available"] <= 0:
                continue
            available.append(candidate.isoformat())
        return available

    def check_parts_availability(self, category: str | None = None) -> list[dict[str, Any]]:
        rows = self._session.execute(
            select(Part, InventoryStock).join(InventoryStock, InventoryStock.part_id == Part.id)
        ).all()
        return [
            {
                "part_number": p.part_number,
                "name": p.name,
                "in_stock": (s.on_hand_qty - s.reserved_qty) > 0,
            }
            for p, s in rows
        ]

    def create_booking(
        self,
        customer_id: str,
        vehicle_id: str,
        service_type_id: str,
        booking_date: str,
        customer_concern: str | None = None,
    ) -> dict[str, Any]:
        booking = self._booking_service.create_booking(
            customer_id=UUID(customer_id),
            vehicle_id=UUID(vehicle_id),
            service_type_id=UUID(service_type_id),
            booking_date=datetime.fromisoformat(booking_date),
            customer_concern=customer_concern,
        )
        return {
            "id": str(booking.id),
            "status": booking.status,
            "booking_date": booking.booking_date.isoformat(),
        }

    def get_customer_bookings(self, customer_id: str) -> list[dict[str, Any]]:
        bookings = self._booking_service.list_for_customer(UUID(customer_id))
        return [
            {
                "id": str(b.id),
                "vehicle_id": str(b.vehicle_id),
                "service_type_id": str(b.service_type_id),
                "booking_date": b.booking_date.isoformat(),
                "customer_concern": b.customer_concern,
                "status": b.status,
            }
            for b in bookings
        ]

    def get_booking_details(self, booking_id: str, customer_id: str) -> dict[str, Any]:
        booking = self._booking_service.get_for_customer(
            customer_id=UUID(customer_id),
            booking_id=UUID(booking_id),
        )
        return {
            "id": str(booking.id),
            "vehicle_id": str(booking.vehicle_id),
            "service_type_id": str(booking.service_type_id),
            "booking_date": booking.booking_date.isoformat(),
            "customer_concern": booking.customer_concern,
            "status": booking.status,
        }

    # ------------------------------------------------------------------
    # SERVICE HISTORY
    # ------------------------------------------------------------------

    def get_vehicle_service_history(self, customer_id: str) -> list[dict[str, Any]]:
        stmt = (
            select(Booking, ServiceOrder)
            .outerjoin(ServiceOrder, ServiceOrder.booking_id == Booking.id)
            .where(Booking.customer_id == UUID(customer_id))
            .order_by(Booking.booking_date.desc())
        )
        rows = self._session.execute(stmt).all()
        return [
            {
                "booking_id": str(b.id),
                "vehicle_id": str(b.vehicle_id),
                "booking_date": b.booking_date.isoformat(),
                "booking_status": b.status,
                "service_order_id": str(so.id) if so else None,
                "service_order_status": so.status if so else None,
            }
            for b, so in rows
        ]

    def get_service_record_details(
        self, service_order_id: str, customer_id: str
    ) -> dict[str, Any] | None:
        row = self._session.execute(
            select(ServiceOrder, Booking)
            .join(Booking, ServiceOrder.booking_id == Booking.id)
            .where(ServiceOrder.id == UUID(service_order_id), Booking.customer_id == UUID(customer_id))
        ).first()
        if row is None:
            return None
        so, b = row
        return {
            "service_order_id": str(so.id),
            "booking_id": str(b.id),
            "vehicle_id": str(b.vehicle_id),
            "status": so.status,
            "check_in_at": so.check_in_at.isoformat(),
            "completed_at": so.completed_at.isoformat() if so.completed_at else None,
        }
