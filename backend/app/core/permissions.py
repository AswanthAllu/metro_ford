"""Unified authentication and role-based permission dependencies."""

from dataclasses import dataclass
from typing import Callable
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.core.security import decode_access_token
from app.db.models import Customer, User
from app.db.session import get_session

_bearer_scheme = HTTPBearer(auto_error=False)

ROLE_PERMISSIONS: dict[str, list[str]] = {
    "ADMIN": [
        "booking.view", "booking.create", "booking.update", "booking.approve", "booking.reject", "booking.cancel",
        "customer.view", "customer.create", "customer.update",
        "vehicle.view", "vehicle.create", "vehicle.update",
        "workshop.view", "workshop.check_in", "workshop.inspect", "workshop.assign",
        "workshop.approve_repair_plan", "workshop.reject_repair_plan", "workshop.execute", "workshop.complete",
        "inventory.view", "inventory.create", "inventory.update", "inventory.adjust_stock",
        "inventory.request_parts", "inventory.approve_request", "inventory.view_movements",
        "users.view", "users.create", "users.update", "users.deactivate", "users.assign_role",
        "roles.view", "roles.create", "roles.update", "roles.assign_permissions",
        "branches.view", "branches.create", "branches.update",
        "reports.view", "audit_logs.view", "assistant.use", "chat.staff",
    ],
    "SERVICE_MANAGER": [
        "booking.view", "booking.create", "booking.update", "booking.approve", "booking.reject", "booking.cancel",
        "customer.view", "vehicle.view",
        "workshop.view", "workshop.check_in", "workshop.inspect", "workshop.assign",
        "workshop.approve_repair_plan", "workshop.reject_repair_plan", "workshop.complete",
        "inventory.view", "inventory.view_movements", "reports.view", "assistant.use", "chat.staff",
    ],
    "INVENTORY_MANAGER": [
        "inventory.view", "inventory.create", "inventory.update", "inventory.adjust_stock",
        "inventory.approve_request", "inventory.view_movements",
        "reports.view", "assistant.use", "chat.staff",
    ],
    "TECHNICIAN": [
        "workshop.view", "workshop.inspect", "workshop.execute",
        "vehicle.view", "inventory.view", "inventory.request_parts",
        "assistant.use", "chat.staff",
    ],
    "SERVICE_DESK": [
        "booking.view", "booking.create", "booking.update", "booking.cancel",
        "customer.view", "customer.create", "customer.update",
        "vehicle.view", "vehicle.create", "vehicle.update",
        "workshop.view", "workshop.check_in", "assistant.use",
    ],
    "CUSTOMER": [
        "booking.view", "booking.create", "booking.update", "booking.cancel",
        "vehicle.view", "vehicle.create", "vehicle.update",
        "assistant.use",
    ],
}


@dataclass
class AuthenticatedActor:
    id: UUID
    email: str
    full_name: str
    role: str
    account_type: str  # "CUSTOMER" | "STAFF"
    permissions: list[str]
    is_active: bool = True
    username: str | None = None
    phone: str | None = None
    role_group: str | None = None
    bay_number: str | None = None
    skills: list[str] | None = None


def get_permissions_for_role(role: str) -> list[str]:
    role_code = role.upper()
    if role_code == "SERVICE_DESK_EXECUTIVE":
        role_code = "SERVICE_DESK"
    elif role_code == "MANAGER":
        role_code = "SERVICE_MANAGER"
    return list(ROLE_PERMISSIONS.get(role_code, []))


def get_current_actor(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> AuthenticatedActor:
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
        subject_id = UUID(str(payload["sub"]))
        role = str(payload.get("role", "CUSTOMER")).upper()
    except (jwt.PyJWTError, KeyError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        ) from exc

    if role == "CUSTOMER":
        customer = session.get(Customer, subject_id)
        if customer is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authenticated customer no longer exists.",
            )
        return AuthenticatedActor(
            id=customer.id,
            email=customer.email or "",
            full_name=customer.name,
            role="CUSTOMER",
            account_type="CUSTOMER",
            permissions=get_permissions_for_role("CUSTOMER"),
            is_active=True,
            username=customer.email,
            phone=customer.phone,
        )

    user = session.scalar(select(User).where(User.id == subject_id))
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authenticated staff account no longer exists.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated.",
        )
    return AuthenticatedActor(
        id=user.id,
        email=user.email,
        full_name=user.name,
        role=user.role.upper(),
        account_type="STAFF",
        permissions=get_permissions_for_role(user.role),
        is_active=user.is_active,
        username=user.username or user.email.split("@")[0],
        phone=user.phone,
        role_group=user.role_group,
        bay_number=user.bay_number,
        skills=list(user.skills) if user.skills else [],
    )


def require_permission(permission: str) -> Callable[..., AuthenticatedActor]:
    def _dep(actor: AuthenticatedActor = Depends(get_current_actor)) -> AuthenticatedActor:
        if permission not in actor.permissions:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing required permission: {permission}",
            )
        return actor

    return _dep


def require_staff(actor: AuthenticatedActor = Depends(get_current_actor)) -> AuthenticatedActor:
    if actor.account_type != "STAFF":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Staff authentication required.",
        )
    return actor
