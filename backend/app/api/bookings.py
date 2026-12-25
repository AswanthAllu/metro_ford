from datetime import date, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from app.api.customers import get_current_customer
from app.config import Settings, get_settings
from app.db.models import Customer
from app.db.session import get_session
from app.repositories.booking import BookingRepository
from app.repositories.vehicle import VehicleRepository
from app.services.booking import BookingService

router = APIRouter(prefix="/api/bookings", tags=["bookings"])


class BookingCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    vehicle_id: UUID
    service_type_id: UUID
    booking_date: datetime
    customer_concern: str | None = None


class BookingRescheduleRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    booking_date: datetime


class BookingResponse(BaseModel):
    id: UUID
    customer_id: UUID
    vehicle_id: UUID
    service_type_id: UUID
    booking_date: datetime
    customer_concern: str | None
    status: str


class CapacityResponse(BaseModel):
    general_service_limit: int
    general_service_available: int
    repair_limit: int
    repair_available: int


def get_booking_service(
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> BookingService:
    return BookingService(
        BookingRepository(session),
        VehicleRepository(session),
        gs_capacity=settings.general_service_daily_capacity,
        repair_capacity=settings.repair_daily_capacity,
    )


@router.get("/capacity", response_model=CapacityResponse)
def get_booking_capacity(
    booking_date: date,
    service: BookingService = Depends(get_booking_service),
) -> CapacityResponse:
    return CapacityResponse(**service.get_daily_capacity(booking_date))


@router.get("", response_model=list[BookingResponse])
def list_my_bookings(
    current_customer: Customer = Depends(get_current_customer),
    service: BookingService = Depends(get_booking_service),
) -> list[BookingResponse]:
    bookings = service.list_for_customer(current_customer.id)
    return [
        BookingResponse(
            id=b.id,
            customer_id=b.customer_id,
            vehicle_id=b.vehicle_id,
            service_type_id=b.service_type_id,
            booking_date=b.booking_date,
            customer_concern=b.customer_concern,
            status=b.status,
        )
        for b in bookings
    ]


@router.post("", response_model=BookingResponse, status_code=status.HTTP_201_CREATED)
def create_booking(
    payload: BookingCreateRequest,
    current_customer: Customer = Depends(get_current_customer),
    service: BookingService = Depends(get_booking_service),
) -> BookingResponse:
    booking = service.create_booking(
        customer_id=current_customer.id,
        vehicle_id=payload.vehicle_id,
        service_type_id=payload.service_type_id,
        booking_date=payload.booking_date,
        customer_concern=payload.customer_concern,
    )
    return BookingResponse(
        id=booking.id,
        customer_id=booking.customer_id,
        vehicle_id=booking.vehicle_id,
        service_type_id=booking.service_type_id,
        booking_date=booking.booking_date,
        customer_concern=booking.customer_concern,
        status=booking.status,
    )


@router.get("/{booking_id}", response_model=BookingResponse)
def get_booking(
    booking_id: UUID,
    current_customer: Customer = Depends(get_current_customer),
    service: BookingService = Depends(get_booking_service),
) -> BookingResponse:
    booking = service.get_for_customer(
        customer_id=current_customer.id,
        booking_id=booking_id,
    )
    return BookingResponse(
        id=booking.id,
        customer_id=booking.customer_id,
        vehicle_id=booking.vehicle_id,
        service_type_id=booking.service_type_id,
        booking_date=booking.booking_date,
        customer_concern=booking.customer_concern,
        status=booking.status,
    )


@router.post("/{booking_id}/cancel", response_model=BookingResponse)
def cancel_booking(
    booking_id: UUID,
    current_customer: Customer = Depends(get_current_customer),
    service: BookingService = Depends(get_booking_service),
) -> BookingResponse:
    booking = service.cancel_booking(
        customer_id=current_customer.id,
        booking_id=booking_id,
    )
    return BookingResponse(
        id=booking.id,
        customer_id=booking.customer_id,
        vehicle_id=booking.vehicle_id,
        service_type_id=booking.service_type_id,
        booking_date=booking.booking_date,
        customer_concern=booking.customer_concern,
        status=booking.status,
    )


@router.patch("/{booking_id}/reschedule", response_model=BookingResponse)
def reschedule_booking(
    booking_id: UUID,
    payload: BookingRescheduleRequest,
    current_customer: Customer = Depends(get_current_customer),
    service: BookingService = Depends(get_booking_service),
) -> BookingResponse:
    booking = service.reschedule_booking(
        customer_id=current_customer.id,
        booking_id=booking_id,
        new_booking_date=payload.booking_date,
    )
    return BookingResponse(
        id=booking.id,
        customer_id=booking.customer_id,
        vehicle_id=booking.vehicle_id,
        service_type_id=booking.service_type_id,
        booking_date=booking.booking_date,
        customer_concern=booking.customer_concern,
        status=booking.status,
    )
