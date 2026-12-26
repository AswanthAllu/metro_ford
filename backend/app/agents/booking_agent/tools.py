from datetime import date, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.config import Settings
from app.core.security import hash_password
from app.db.models import Booking, Customer, InventoryStock, Part, ServiceOrder, ServiceType, Vehicle, VehicleModel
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
            booking_window_days=settings.booking_window_days,
        )

    def get_authenticated_customer(self, customer_id: str) -> dict[str, Any] | None:
        customer = self._customer_repo.get_by_id(UUID(customer_id))
        if customer is None:
            return None
        return {"id": str(customer.id), "name": customer.name, "email": customer.email}

    def get_vehicle_models(self) -> list[dict[str, Any]]:
        rows = self._session.scalars(
            select(VehicleModel).order_by(VehicleModel.model_name.asc())
        ).all()
        return [
            {
                "id": str(m.id),
                "code": m.code,
                "model_name": m.model_name,
                "variant": m.variant,
                "fuel_type": m.fuel_type,
            }
            for m in rows
        ]

    def get_customer_vehicles(self, customer_id: str) -> list[dict[str, Any]]:
        vehicles = self._vehicle_service.list_for_customer(UUID(customer_id))
        models_by_id = {
            m.id: m for m in self._session.scalars(select(VehicleModel)).all()
        }
        return [
            {
                "id": str(v.id),
                "vehicle_model_id": str(v.vehicle_model_id),
                "model_name": models_by_id[v.vehicle_model_id].model_name
                if v.vehicle_model_id in models_by_id
                else None,
                "variant": models_by_id[v.vehicle_model_id].variant
                if v.vehicle_model_id in models_by_id
                else None,
                "fuel_type": models_by_id[v.vehicle_model_id].fuel_type
                if v.vehicle_model_id in models_by_id
                else None,
                "registration_number": v.registration_number,
                "manufacturing_year": v.manufacturing_year,
            }
            for v in vehicles
        ]

    def get_vehicle_details(self, vehicle_id: str, customer_id: str) -> dict[str, Any] | None:
        v: Vehicle | None = self._vehicle_repo.get_by_id(UUID(vehicle_id))
        if v is None or str(v.customer_id) != customer_id:
            return None
        model = self._session.get(VehicleModel, v.vehicle_model_id)
        return {
            "id": str(v.id),
            "vehicle_model_id": str(v.vehicle_model_id),
            "model_name": model.model_name if model else None,
            "variant": model.variant if model else None,
            "fuel_type": model.fuel_type if model else None,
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

    def get_service_categories(self) -> list[dict[str, Any]]:
        rows = self._session.scalars(
            select(ServiceType).where(ServiceType.category.in_(("SERVICE", "REPAIR")))
        ).all()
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
        self, start_date: str, category: str = "SERVICE"
    ) -> list[str]:
        base = date.fromisoformat(start_date[:10])
        return self._booking_service.suggest_alternative_dates(base, category)

    def check_parts_availability(self, category: str | None = None) -> list[dict[str, Any]]:
        stmt = select(Part, InventoryStock).join(InventoryStock, InventoryStock.part_id == Part.id)
        if category and category.strip():
            stmt = stmt.where(Part.category == category.strip().lower())
        rows = self._session.execute(stmt).all()
        return [
            {
                "part_number": p.part_number,
                "name": p.name,
                "category": p.category,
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
            source="AI_ASSISTANT",
        )
        return {
            "id": str(booking.id),
            "booking_number": booking.booking_number,
            "status": booking.status,
            "booking_date": booking.booking_date.isoformat(),
        }

    def get_customer_bookings(self, customer_id: str) -> list[dict[str, Any]]:
        bookings = self._booking_service.list_for_customer(UUID(customer_id))
        return [
            {
                "id": str(b.id),
                "booking_number": b.booking_number,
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
            "booking_number": booking.booking_number,
            "vehicle_id": str(booking.vehicle_id),
            "service_type_id": str(booking.service_type_id),
            "booking_date": booking.booking_date.isoformat(),
            "customer_concern": booking.customer_concern,
            "status": booking.status,
        }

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

    def find_or_search_customers(self, query: str) -> list[dict[str, Any]]:
        """Staff walk-in tool: search customers by name, phone, or email."""
        q = f"%{query.strip()}%"
        rows = self._session.scalars(
            select(Customer)
            .where(
                or_(
                    Customer.name.ilike(q),
                    Customer.email.ilike(q),
                    Customer.phone.ilike(q),
                )
            )
            .limit(10)
        ).all()
        results: list[dict[str, Any]] = []
        for c in rows:
            vehs = self.get_customer_vehicles(str(c.id))
            results.append(
                {
                    "id": str(c.id),
                    "name": c.name,
                    "email": c.email,
                    "phone": c.phone,
                    "vehicles": vehs,
                }
            )
        return results

    def register_walkin_customer(
        self,
        name: str,
        phone: str,
        email: str | None = None,
        address: str | None = None,
    ) -> dict[str, Any]:
        """Staff walk-in tool: register a new walk-in customer account."""
        clean_name = name.strip()
        clean_phone = phone.strip()
        clean_email = email.strip().lower() if email and email.strip() else None
        if clean_email:
            existing = self._session.scalar(
                select(Customer).where(Customer.email == clean_email)
            )
            if existing is not None:
                return {
                    "id": str(existing.id),
                    "name": existing.name,
                    "email": existing.email,
                    "phone": existing.phone,
                    "already_existed": True,
                }
        cust = Customer(
            name=clean_name,
            phone=clean_phone,
            email=clean_email,
            address=address.strip() if address and address.strip() else None,
            password_hash=hash_password("Ford@2026!"),
        )
        self._session.add(cust)
        self._session.commit()
        self._session.refresh(cust)
        return {
            "id": str(cust.id),
            "name": cust.name,
            "email": cust.email,
            "phone": cust.phone,
            "already_existed": False,
        }
