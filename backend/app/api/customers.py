from datetime import datetime
from uuid import UUID

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.core.security import decode_access_token
from app.db.models import Booking, Customer, ServiceOrder
from app.db.session import get_session
from app.repositories.customer import CustomerRepository

router = APIRouter(prefix="/api/customers", tags=["customers"])
_bearer_scheme = HTTPBearer(auto_error=False)


class CustomerProfileResponse(BaseModel):
    id: UUID
    name: str
    email: str | None


class UpdateProfileRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=150)
    email: EmailStr | None = None


def get_current_customer(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> Customer:
    token = (
        credentials.credentials if credentials else None
    ) or request.cookies.get("access_token")
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    secret = (
        settings.jwt_secret_key.get_secret_value()
        if settings.jwt_secret_key is not None
        else None
    )
    if not secret:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="JWT secret key is not configured.",
        )

    try:
        payload = decode_access_token(
            token,
            secret_key=secret,
            algorithm=settings.jwt_algorithm,
        )
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token.",
        ) from exc

    if payload.get("role") != "CUSTOMER":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Customer role required.",
        )

    try:
        customer_id = UUID(str(payload.get("sub")))
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token subject.",
        ) from exc

    customer = CustomerRepository(session).get_by_id(customer_id)
    if customer is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Customer not found.",
        )
    return customer


@router.get("/me", response_model=CustomerProfileResponse)
def get_my_profile(
    current_customer: Customer = Depends(get_current_customer),
) -> CustomerProfileResponse:
    return CustomerProfileResponse(
        id=current_customer.id,
        name=current_customer.name,
        email=current_customer.email,
    )


@router.patch("/me", response_model=CustomerProfileResponse)
def update_my_profile(
    payload: UpdateProfileRequest,
    current_customer: Customer = Depends(get_current_customer),
    session: Session = Depends(get_session),
) -> CustomerProfileResponse:
    updated = CustomerRepository(session).update_profile(
        current_customer,
        name=payload.name.strip() if payload.name is not None else None,
        email=str(payload.email).strip().lower() if payload.email is not None else None,
    )
    return CustomerProfileResponse(
        id=updated.id,
        name=updated.name,
        email=updated.email,
    )


class ServiceHistoryItem(BaseModel):
    booking_id: UUID
    vehicle_id: UUID
    booking_date: datetime
    booking_status: str
    service_order_id: UUID | None
    service_order_status: str | None


class NotificationItem(BaseModel):
    booking_id: UUID
    message: str
    booking_date: datetime


@router.get("/me/history", response_model=list[ServiceHistoryItem])
def get_my_service_history(
    current_customer: Customer = Depends(get_current_customer),
    session: Session = Depends(get_session),
) -> list[ServiceHistoryItem]:
    rows = session.execute(
        select(Booking, ServiceOrder)
        .outerjoin(ServiceOrder, ServiceOrder.booking_id == Booking.id)
        .where(Booking.customer_id == current_customer.id)
        .order_by(Booking.booking_date.desc())
    ).all()
    return [
        ServiceHistoryItem(
            booking_id=b.id,
            vehicle_id=b.vehicle_id,
            booking_date=b.booking_date,
            booking_status=b.status,
            service_order_id=so.id if so else None,
            service_order_status=so.status if so else None,
        )
        for b, so in rows
    ]


@router.get("/me/notifications", response_model=list[NotificationItem])
def get_my_notifications(
    current_customer: Customer = Depends(get_current_customer),
    session: Session = Depends(get_session),
) -> list[NotificationItem]:
    bookings = session.scalars(
        select(Booking)
        .where(Booking.customer_id == current_customer.id)
        .order_by(Booking.booking_date.desc())
    ).all()
    return [
        NotificationItem(
            booking_id=b.id,
            message=f"Booking {b.booking_number or str(b.id)[:8].upper()} is currently {b.status.replace('_', ' ')}.",
            booking_date=b.booking_date,
        )
        for b in bookings
    ]
