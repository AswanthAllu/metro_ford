from datetime import date, datetime
from uuid import UUID

from fastapi import HTTPException, status

from app.db.models import Booking
from app.repositories.booking import BookingRepository
from app.repositories.vehicle import VehicleRepository


class BookingService:
    def __init__(
        self,
        booking_repo: BookingRepository,
        vehicle_repo: VehicleRepository,
        gs_capacity: int = 20,
        repair_capacity: int = 5,
    ) -> None:
        self._booking_repo = booking_repo
        self._vehicle_repo = vehicle_repo
        self._gs_capacity = gs_capacity
        self._repair_capacity = repair_capacity

    def get_daily_capacity(self, target_date: date) -> dict[str, int]:
        gs_used = self._booking_repo.count_active_by_date_and_categories(
            target_date, ("SERVICE", "BOTH")
        )
        repair_used = self._booking_repo.count_active_by_date_and_categories(
            target_date, ("REPAIR", "BOTH")
        )
        return {
            "general_service_limit": self._gs_capacity,
            "general_service_available": max(0, self._gs_capacity - gs_used),
            "repair_limit": self._repair_capacity,
            "repair_available": max(0, self._repair_capacity - repair_used),
        }

    def _ensure_capacity(self, target_date: date, category: str) -> None:
        cap = self.get_daily_capacity(target_date)
        if category in ("SERVICE", "BOTH") and cap["general_service_available"] <= 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="General Service daily capacity is full for the selected date.",
            )
        if category in ("REPAIR", "BOTH") and cap["repair_available"] <= 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Repair daily capacity is full for the selected date.",
            )

    def list_for_customer(self, customer_id: UUID) -> list[Booking]:
        return self._booking_repo.list_by_customer(customer_id)

    def get_for_customer(self, *, customer_id: UUID, booking_id: UUID) -> Booking:
        booking = self._booking_repo.get_by_id(booking_id)
        if booking is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Booking not found.",
            )
        if booking.customer_id != customer_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to this booking.",
            )
        return booking

    def create_booking(
        self,
        *,
        customer_id: UUID,
        vehicle_id: UUID,
        service_type_id: UUID,
        booking_date: datetime,
        customer_concern: str | None,
    ) -> Booking:
        vehicle = self._vehicle_repo.get_by_id(vehicle_id)
        if vehicle is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle not found.",
            )
        if vehicle.customer_id != customer_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Vehicle does not belong to the authenticated customer.",
            )
        service_type = self._booking_repo.get_service_type(service_type_id)
        category = service_type.category if service_type is not None else "SERVICE"
        self._ensure_capacity(booking_date.date(), category)

        return self._booking_repo.create(
            customer_id=customer_id,
            vehicle_id=vehicle_id,
            service_type_id=service_type_id,
            booking_date=booking_date,
            customer_concern=customer_concern,
            status="CONFIRMED",
        )

    def cancel_booking(self, *, customer_id: UUID, booking_id: UUID) -> Booking:
        booking = self.get_for_customer(customer_id=customer_id, booking_id=booking_id)
        if booking.status == "CANCELLED":
            return booking
        if self._booking_repo.has_service_order(booking.id):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot cancel a booking that has already been checked in.",
            )
        return self._booking_repo.update_status(booking, "CANCELLED")

    def reschedule_booking(
        self, *, customer_id: UUID, booking_id: UUID, new_booking_date: datetime
    ) -> Booking:
        booking = self.get_for_customer(customer_id=customer_id, booking_id=booking_id)
        if booking.status == "CANCELLED":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot reschedule a cancelled booking.",
            )
        if self._booking_repo.has_service_order(booking.id):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot reschedule a booking that has already been checked in.",
            )
        service_type = self._booking_repo.get_service_type(booking.service_type_id)
        category = service_type.category if service_type is not None else "SERVICE"
        self._ensure_capacity(new_booking_date.date(), category)
        return self._booking_repo.update_booking_date(booking, new_booking_date)
