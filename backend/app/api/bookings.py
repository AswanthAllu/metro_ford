from datetime import date, datetime
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.customers import get_current_customer
from app.config import Settings, get_settings
from app.core.permissions import AuthenticatedActor, get_current_actor, get_permissions_for_role
from app.db.models import Customer, Vehicle, VehicleModel
from app.db.session import get_session
from app.repositories.booking import BookingRepository
from app.repositories.vehicle import VehicleRepository
from app.services.booking import BookingService

router = APIRouter(prefix="/api/bookings", tags=["bookings"])
_bearer_scheme = HTTPBearer(auto_error=False)


class BookingCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    customer_id: UUID | None = None
    vehicle_id: UUID | None = None
    vehicle_model_id: UUID | None = None
    service_type_id: UUID
    booking_date: datetime
    customer_concern: str | None = None
    duration_days: int = Field(default=1, ge=1, le=5)
    source: str = "STAFF"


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
    duration_days: int = 1
    source: str = "STAFF"
    booking_number: str | None = None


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
        booking_window_days=settings.booking_window_days,
    )


def get_booking_actor(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> AuthenticatedActor:
    # Support existing unit tests that override get_current_customer
    override_fn = request.app.dependency_overrides.get(get_current_customer)
    if override_fn is not None:
        cust: Customer = override_fn()
        return AuthenticatedActor(
            id=cust.id,
            email=cust.email or "",
            full_name=cust.name,
            role="CUSTOMER",
            account_type="CUSTOMER",
            permissions=get_permissions_for_role("CUSTOMER"),
        )
    return get_current_actor(request, credentials, session, settings)


def _to_response(b) -> BookingResponse:
    return BookingResponse(
        id=b.id,
        customer_id=b.customer_id,
        vehicle_id=b.vehicle_id,
        service_type_id=b.service_type_id,
        booking_date=b.booking_date,
        customer_concern=b.customer_concern,
        status=b.status,
        duration_days=getattr(b, "duration_days", 1) or 1,
        source=getattr(b, "source", "STAFF") or "STAFF",
        booking_number=getattr(b, "booking_number", None),
    )


@router.get("/capacity", response_model=CapacityResponse)
def get_booking_capacity(
    booking_date: date,
    service: BookingService = Depends(get_booking_service),
) -> CapacityResponse:
    return CapacityResponse(**service.get_daily_capacity(booking_date))


@router.get("", response_model=list[BookingResponse])
def list_bookings(
    actor: AuthenticatedActor = Depends(get_booking_actor),
    service: BookingService = Depends(get_booking_service),
) -> list[BookingResponse]:
    if actor.account_type == "STAFF":
        if "booking.view" not in actor.permissions:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Missing permission: booking.view",
            )
        return [_to_response(b) for b in service.list_all()]
    return [_to_response(b) for b in service.list_for_customer(actor.id)]


@router.post("", response_model=BookingResponse, status_code=status.HTTP_201_CREATED)
def create_booking(
    payload: BookingCreateRequest,
    actor: AuthenticatedActor = Depends(get_booking_actor),
    service: BookingService = Depends(get_booking_service),
    session: Session = Depends(get_session),
) -> BookingResponse:
    if actor.account_type == "STAFF":
        if "booking.create" not in actor.permissions:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Missing permission: booking.create",
            )
        if payload.customer_id is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="customer_id is required when staff creates a booking.",
            )
        target_customer_id = payload.customer_id
    else:
        target_customer_id = actor.id

    target_vehicle_id = payload.vehicle_id
    if target_vehicle_id is None:
        if payload.vehicle_model_id is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Provide either vehicle_id or vehicle_model_id.",
            )
        model = session.get(VehicleModel, payload.vehicle_model_id)
        if model is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Vehicle model not found.",
            )
        existing_vehicle = session.scalar(
            select(Vehicle).where(
                Vehicle.customer_id == target_customer_id,
                Vehicle.vehicle_model_id == model.id,
            )
        )
        if existing_vehicle is None:
            existing_vehicle = Vehicle(
                customer_id=target_customer_id,
                vehicle_model_id=model.id,
                registration_number=f"FD-{uuid4().hex[:6].upper()}",
                manufacturing_year=2025,
                color="Oxford White",
                odometer_km=0,
            )
            session.add(existing_vehicle)
            session.flush()
        target_vehicle_id = existing_vehicle.id

    booking = service.create_booking(
        customer_id=target_customer_id,
        vehicle_id=target_vehicle_id,
        service_type_id=payload.service_type_id,
        booking_date=payload.booking_date,
        customer_concern=payload.customer_concern,
        duration_days=payload.duration_days,
        source=payload.source,
    )
    return _to_response(booking)


@router.get("/{booking_id}", response_model=BookingResponse)
def get_booking(
    booking_id: UUID,
    actor: AuthenticatedActor = Depends(get_booking_actor),
    service: BookingService = Depends(get_booking_service),
) -> BookingResponse:
    if actor.account_type == "STAFF" and "booking.view" in actor.permissions:
        booking = service._booking_repo.get_by_id(booking_id)
        if booking is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Booking not found.")
        return _to_response(booking)
    booking = service.get_for_customer(customer_id=actor.id, booking_id=booking_id)
    return _to_response(booking)


@router.post("/{booking_id}/cancel", response_model=BookingResponse)
def cancel_booking(
    booking_id: UUID,
    actor: AuthenticatedActor = Depends(get_booking_actor),
    service: BookingService = Depends(get_booking_service),
) -> BookingResponse:
    if actor.account_type == "STAFF" and "booking.cancel" in actor.permissions:
        b = service._booking_repo.get_by_id(booking_id)
        if b is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Booking not found.")
        booking = service.cancel_booking(customer_id=b.customer_id, booking_id=booking_id)
        return _to_response(booking)
    booking = service.cancel_booking(customer_id=actor.id, booking_id=booking_id)
    return _to_response(booking)


@router.patch("/{booking_id}/reschedule", response_model=BookingResponse)
def reschedule_booking(
    booking_id: UUID,
    payload: BookingRescheduleRequest,
    actor: AuthenticatedActor = Depends(get_booking_actor),
    service: BookingService = Depends(get_booking_service),
) -> BookingResponse:
    if actor.account_type == "STAFF" and "booking.update" in actor.permissions:
        b = service._booking_repo.get_by_id(booking_id)
        if b is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Booking not found.")
        booking = service.reschedule_booking(
            customer_id=b.customer_id,
            booking_id=booking_id,
            new_booking_date=payload.booking_date,
        )
        return _to_response(booking)
    booking = service.reschedule_booking(
        customer_id=actor.id,
        booking_id=booking_id,
        new_booking_date=payload.booking_date,
    )
    return _to_response(booking)
