from datetime import date, datetime, time
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import Booking, ServiceOrder, ServiceType


class BookingRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def get_by_id(self, booking_id: UUID) -> Booking | None:
        return self._session.get(Booking, booking_id)

    def get_service_type(self, service_type_id: UUID) -> ServiceType | None:
        return self._session.get(ServiceType, service_type_id)

    def has_service_order(self, booking_id: UUID) -> bool:
        stmt = select(ServiceOrder.id).where(ServiceOrder.booking_id == booking_id)
        return self._session.scalar(stmt) is not None

    def count_active_by_date_and_categories(
        self, target_date: date, categories: tuple[str, ...]
    ) -> int:
        start_dt = datetime.combine(target_date, time.min)
        end_dt = datetime.combine(target_date, time.max)
        stmt = (
            select(func.count(Booking.id))
            .join(ServiceType, Booking.service_type_id == ServiceType.id)
            .where(
                Booking.booking_date >= start_dt,
                Booking.booking_date <= end_dt,
                Booking.status != "CANCELLED",
                ServiceType.category.in_(categories),
            )
        )
        return int(self._session.scalar(stmt) or 0)

    def list_by_customer(self, customer_id: UUID) -> list[Booking]:
        stmt = (
            select(Booking)
            .where(Booking.customer_id == customer_id)
            .order_by(Booking.booking_date.asc(), Booking.id.asc())
        )
        return list(self._session.scalars(stmt).all())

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
        booking = Booking(
            customer_id=customer_id,
            vehicle_id=vehicle_id,
            service_type_id=service_type_id,
            booking_date=booking_date,
            customer_concern=customer_concern,
            status=status,
        )
        self._session.add(booking)
        self._session.commit()
        self._session.refresh(booking)
        return booking

    def update_status(self, booking: Booking, status: str) -> Booking:
        booking.status = status
        self._session.commit()
        self._session.refresh(booking)
        return booking

    def update_booking_date(self, booking: Booking, booking_date: datetime) -> Booking:
        booking.booking_date = booking_date
        self._session.commit()
        self._session.refresh(booking)
        return booking
