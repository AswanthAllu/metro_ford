from datetime import date, datetime, time, timedelta
from uuid import UUID

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.db.models import Booking, BookingAllocation, ServiceOrder, ServiceType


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

    def acquire_capacity_lock(self, target_date: date) -> None:
        """Acquire a PostgreSQL transaction-scoped advisory lock for the given date."""
        bind = self._session.get_bind()
        if bind is not None and bind.dialect.name == "postgresql":
            lock_key = int(target_date.strftime("%Y%m%d"))
            self._session.execute(
                text("SELECT pg_advisory_xact_lock(:key)"),
                {"key": lock_key},
            )

    def has_active_duplicate_booking(
        self, *, vehicle_id: UUID, target_date: date, category: str
    ) -> bool:
        start_dt = datetime.combine(target_date, time.min)
        end_dt = datetime.combine(target_date, time.max)
        stmt = (
            select(Booking.id)
            .join(ServiceType, Booking.service_type_id == ServiceType.id)
            .where(
                Booking.vehicle_id == vehicle_id,
                Booking.status != "CANCELLED",
                Booking.booking_date >= start_dt,
                Booking.booking_date <= end_dt,
                ServiceType.category == category,
            )
        )
        return self._session.scalar(stmt) is not None

    def count_active_by_date_and_categories(
        self,
        target_date: date,
        categories: tuple[str, ...],
        exclude_booking_id: UUID | None = None,
    ) -> int:
        # Prefer BookingAllocation when rows exist for multi-day & single-day slots
        mapped_categories = set()
        for cat in categories:
            if cat == "SERVICE":
                mapped_categories.add("GENERAL")
            elif cat == "REPAIR":
                mapped_categories.add("REPAIR")
            else:
                mapped_categories.add(cat)

        alloc_stmt = (
            select(func.count(BookingAllocation.id))
            .join(Booking, BookingAllocation.booking_id == Booking.id)
            .where(
                BookingAllocation.allocation_date == target_date,
                Booking.status != "CANCELLED",
                BookingAllocation.service_category.in_(tuple(mapped_categories)),
            )
        )
        if exclude_booking_id is not None:
            alloc_stmt = alloc_stmt.where(Booking.id != exclude_booking_id)
        alloc_count = int(self._session.scalar(alloc_stmt) or 0)

        # Also count legacy bookings that do not have BookingAllocation rows
        start_dt = datetime.combine(target_date, time.min)
        end_dt = datetime.combine(target_date, time.max)
        subq = select(BookingAllocation.booking_id).where(
            BookingAllocation.booking_id == Booking.id
        )
        legacy_stmt = (
            select(func.count(Booking.id))
            .join(ServiceType, Booking.service_type_id == ServiceType.id)
            .where(
                Booking.booking_date >= start_dt,
                Booking.booking_date <= end_dt,
                Booking.status != "CANCELLED",
                ServiceType.category.in_(categories),
                ~subq.exists(),
            )
        )
        if exclude_booking_id is not None:
            legacy_stmt = legacy_stmt.where(Booking.id != exclude_booking_id)
        legacy_count = int(self._session.scalar(legacy_stmt) or 0)
        return alloc_count + legacy_count

    def has_overlapping_booking(
        self,
        vehicle_id: UUID,
        dates: list[date],
        exclude_booking_id: UUID | None = None,
    ) -> bool:
        if not dates:
            return False

        alloc_stmt = (
            select(BookingAllocation.id)
            .join(Booking, BookingAllocation.booking_id == Booking.id)
            .where(
                Booking.vehicle_id == vehicle_id,
                Booking.status != "CANCELLED",
                BookingAllocation.allocation_date.in_(dates),
            )
        )
        if exclude_booking_id is not None:
            alloc_stmt = alloc_stmt.where(Booking.id != exclude_booking_id)
        if self._session.scalar(alloc_stmt) is not None:
            return True

        subq = select(BookingAllocation.booking_id).where(
            BookingAllocation.booking_id == Booking.id
        )
        for d in dates:
            start_dt = datetime.combine(d, time.min)
            end_dt = datetime.combine(d, time.max)
            legacy_stmt = select(Booking.id).where(
                Booking.vehicle_id == vehicle_id,
                Booking.status != "CANCELLED",
                Booking.booking_date >= start_dt,
                Booking.booking_date <= end_dt,
                ~subq.exists(),
            )
            if exclude_booking_id is not None:
                legacy_stmt = legacy_stmt.where(Booking.id != exclude_booking_id)
            if self._session.scalar(legacy_stmt) is not None:
                return True
        return False

    def list_by_customer(self, customer_id: UUID) -> list[Booking]:
        stmt = (
            select(Booking)
            .where(Booking.customer_id == customer_id)
            .order_by(Booking.booking_date.asc(), Booking.id.asc())
        )
        return list(self._session.scalars(stmt).all())

    def list_all(self) -> list[Booking]:
        stmt = select(Booking).order_by(Booking.booking_date.asc(), Booking.id.asc())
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
        duration_days: int = 1,
        source: str = "STAFF",
        booking_number: str | None = None,
        allocations: list[tuple[date, str]] | None = None,
    ) -> Booking:
        booking = Booking(
            customer_id=customer_id,
            vehicle_id=vehicle_id,
            service_type_id=service_type_id,
            booking_date=booking_date,
            customer_concern=customer_concern,
            status=status,
            duration_days=duration_days,
            source=source,
            booking_number=booking_number,
        )
        self._session.add(booking)
        self._session.flush()

        if allocations:
            for alloc_date, alloc_cat in allocations:
                self._session.add(
                    BookingAllocation(
                        booking_id=booking.id,
                        allocation_date=alloc_date,
                        service_category=alloc_cat,
                    )
                )

        self._session.commit()
        self._session.refresh(booking)
        return booking

    def update_status(self, booking: Booking, status: str) -> Booking:
        booking.status = status
        self._session.commit()
        self._session.refresh(booking)
        return booking

    def update_booking_date(
        self,
        booking: Booking,
        booking_date: datetime,
        allocations: list[tuple[date, str]] | None = None,
    ) -> Booking:
        booking.booking_date = booking_date
        if allocations is not None:
            existing = self._session.scalars(
                select(BookingAllocation).where(BookingAllocation.booking_id == booking.id)
            ).all()
            for row in existing:
                self._session.delete(row)
            self._session.flush()
            for alloc_date, alloc_cat in allocations:
                self._session.add(
                    BookingAllocation(
                        booking_id=booking.id,
                        allocation_date=alloc_date,
                        service_category=alloc_cat,
                    )
                )
        self._session.commit()
        self._session.refresh(booking)
        return booking
