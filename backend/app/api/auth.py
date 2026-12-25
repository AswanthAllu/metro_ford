from datetime import UTC, datetime
from hashlib import sha256
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.core.permissions import AuthenticatedActor, get_current_actor, get_permissions_for_role
from app.core.security import (
    create_access_token,
    decrypt_rsa_oaep,
    get_rsa_public_key_pem,
    hash_password,
    verify_password,
)
from app.db.models import Customer, User, UserInvitation
from app.db.session import get_session
from app.repositories.customer import CustomerRepository
from app.services.auth import CustomerAuthService, rate_limiter, validate_password_strength

router = APIRouter(prefix="/api/auth", tags=["auth"])


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=150)
    email: EmailStr | None = None
    password: str = Field(min_length=8, max_length=128)


class CustomerSelfRegisterRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    full_name: str | None = Field(default=None, min_length=1, max_length=150)
    name: str | None = Field(default=None, min_length=1, max_length=150)
    email: EmailStr | None = None
    password: str | None = Field(default=None, min_length=8, max_length=128)
    encrypted_email: str | None = None
    encrypted_password: str | None = None


class StaffRegisterRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    full_name: str = Field(min_length=1, max_length=150)
    email: EmailStr
    invitation_token: str = Field(min_length=8, max_length=256)
    password: str = Field(min_length=8, max_length=128)


class CustomerResponse(BaseModel):
    id: UUID
    name: str
    email: str | None


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr | None = None
    identifier: str | None = Field(default=None, min_length=1, max_length=255)
    password: str | None = Field(default=None, min_length=1, max_length=128)
    encrypted_email: str | None = None
    encrypted_password: str | None = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    data: dict[str, Any] | None = None


class PublicKeyResponse(BaseModel):
    public_key: str


def get_auth_service(
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> CustomerAuthService:
    return CustomerAuthService(CustomerRepository(session), settings)


def _serialize_actor(actor: AuthenticatedActor) -> dict[str, Any]:
    return {
        "id": str(actor.id),
        "email": actor.email,
        "username": actor.username or actor.email.split("@")[0],
        "fullName": actor.full_name,
        "phone": actor.phone or "",
        "accountType": actor.account_type,
        "status": "ACTIVE" if actor.is_active else "INACTIVE",
        "branchId": "branch_main",
        "branchName": "Metro Ford – Main Station",
        "roles": [
            {
                "id": f"role_{actor.role.lower()}",
                "code": actor.role,
                "name": actor.role.replace("_", " ").title(),
            }
        ],
        "permissions": actor.permissions,
        "sessionId": "jwt",
        "employee": (
            {
                "employeeCode": f"EMP-{str(actor.id)[:4].upper()}",
                "department": "Workshop" if actor.role == "TECHNICIAN" else "Dealership",
                "designation": actor.role.replace("_", " ").title(),
                "skills": actor.skills or [],
                "roleGroup": actor.role_group,
                "bayNumber": actor.bay_number,
            }
            if actor.account_type == "STAFF"
            else None
        ),
    }


@router.get("/public-key", response_model=PublicKeyResponse)
def get_public_key() -> PublicKeyResponse:
    return PublicKeyResponse(public_key=get_rsa_public_key_pem())


@router.post("/register", response_model=CustomerResponse, status_code=status.HTTP_201_CREATED)
def register_customer(
    payload: RegisterRequest,
    service: CustomerAuthService = Depends(get_auth_service),
) -> CustomerResponse:
    customer = service.register(
        name=payload.name,
        email=str(payload.email) if payload.email is not None else None,
        password=payload.password,
    )
    return CustomerResponse(id=customer.id, name=customer.name, email=customer.email)


@router.post("/register/customer", status_code=status.HTTP_201_CREATED)
def register_customer_portal(
    payload: CustomerSelfRegisterRequest,
    service: CustomerAuthService = Depends(get_auth_service),
) -> dict[str, Any]:
    display_name = (payload.full_name or payload.name or "").strip()
    if not display_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="full_name is required.",
        )
    raw_email = str(payload.email) if payload.email else ""
    raw_password = payload.password or ""
    if payload.encrypted_email and payload.encrypted_password:
        try:
            raw_email = decrypt_rsa_oaep(payload.encrypted_email)
            raw_password = decrypt_rsa_oaep(payload.encrypted_password)
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid encrypted credentials.",
            ) from exc
    if not raw_email or not raw_password:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide email and password or encrypted_email and encrypted_password.",
        )
    customer = service.register(
        name=display_name,
        email=raw_email.strip().lower(),
        password=raw_password,
    )
    return {
        "data": {
            "id": str(customer.id),
            "fullName": customer.name,
            "email": customer.email,
            "role": "CUSTOMER",
        }
    }


@router.post("/register/staff", status_code=status.HTTP_201_CREATED)
def register_staff_via_invitation(
    payload: StaffRegisterRequest,
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    validate_password_strength(payload.password)
    clean_email = str(payload.email).strip().lower()
    token_hash = sha256(payload.invitation_token.strip().encode("utf-8")).hexdigest()
    now = datetime.now(UTC).replace(tzinfo=None)

    invite = session.scalar(
        select(UserInvitation).where(UserInvitation.token_hash == token_hash)
    )
    if invite is None or invite.email.lower() != clean_email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid staff invitation token or email.",
        )
    if invite.used_at is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Invitation token has already been used.",
        )
    if invite.expires_at < now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invitation token has expired.",
        )

    existing = session.scalar(select(User).where(User.email == clean_email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A staff account with this email already exists.",
        )

    user = User(
        name=payload.full_name.strip(),
        email=clean_email,
        username=clean_email.split("@")[0],
        password_hash=hash_password(payload.password),
        role=invite.role.upper(),
        is_active=True,
    )
    invite.used_at = now
    session.add(user)
    session.commit()
    session.refresh(user)
    return {
        "data": {
            "id": str(user.id),
            "fullName": user.name,
            "email": user.email,
            "role": user.role,
        }
    }


@router.post("/login", response_model=TokenResponse, status_code=status.HTTP_200_OK)
def login_customer(
    payload: LoginRequest,
    request: Request,
    response: Response,
    service: CustomerAuthService = Depends(get_auth_service),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> TokenResponse:
    raw_identifier: str | None = None
    password: str | None = None

    if payload.encrypted_email and payload.encrypted_password:
        try:
            raw_identifier = decrypt_rsa_oaep(payload.encrypted_email)
            password = decrypt_rsa_oaep(payload.encrypted_password)
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid encrypted credentials.",
            ) from exc
    elif (payload.email or payload.identifier) and payload.password:
        raw_identifier = str(payload.email or payload.identifier)
        password = payload.password
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide either encrypted_email/encrypted_password or email/identifier and password.",
        )

    clean_id = raw_identifier.strip().lower()
    client_host = request.client.host if request.client else "unknown"

    # Try staff User authentication in PostgreSQL first (when session is a real DB session)
    staff_user: User | None = None
    try:
        staff_user = session.scalar(
            select(User).where(
                or_(User.email == clean_id, User.username == clean_id)
            )
        )
    except Exception:
        staff_user = None

    if staff_user is not None:
        rate_limiter.check_and_record(
            f"{client_host}:{clean_id}",
            settings.login_rate_limit_attempts,
            settings.login_rate_limit_window_seconds,
        )
        if not verify_password(password, staff_user.password_hash):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid email or password.",
            )
        if not staff_user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Account is deactivated.",
            )
        staff_user.last_login_at = datetime.now(UTC).replace(tzinfo=None)
        session.commit()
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
        role_code = staff_user.role.upper()
        token = create_access_token(
            subject=staff_user.id,
            role=role_code,
            secret_key=secret,
            algorithm=settings.jwt_algorithm,
            expires_minutes=settings.jwt_expire_minutes,
        )
        actor = AuthenticatedActor(
            id=staff_user.id,
            email=staff_user.email,
            full_name=staff_user.name,
            role=role_code,
            account_type="STAFF",
            permissions=get_permissions_for_role(role_code),
            is_active=staff_user.is_active,
            username=staff_user.username or staff_user.email.split("@")[0],
            phone=staff_user.phone,
            role_group=staff_user.role_group,
            bay_number=staff_user.bay_number,
            skills=list(staff_user.skills) if staff_user.skills else [],
        )
        response.set_cookie(
            key="access_token",
            value=token,
            httponly=True,
            samesite="lax",
            secure=settings.cookie_secure,
            max_age=settings.jwt_expire_minutes * 60,
        )
        return TokenResponse(access_token=token, data={"user": _serialize_actor(actor)})

    # Fall back to Customer authentication
    token = service.login(
        email=clean_id,
        password=password,
        client_key=client_host,
    )
    customer = session.scalar(select(Customer).where(Customer.email == clean_id))
    user_payload: dict[str, Any] | None = None
    if customer is not None:
        cust_actor = AuthenticatedActor(
            id=customer.id,
            email=customer.email or clean_id,
            full_name=customer.name,
            role="CUSTOMER",
            account_type="CUSTOMER",
            permissions=get_permissions_for_role("CUSTOMER"),
            is_active=True,
            username=customer.email or clean_id,
            phone=customer.phone,
        )
        user_payload = {"user": _serialize_actor(cust_actor)}
    response.set_cookie(
        key="access_token",
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        max_age=settings.jwt_expire_minutes * 60,
    )
    return TokenResponse(access_token=token, data=user_payload)


@router.get("/me")
def get_me(actor: AuthenticatedActor = Depends(get_current_actor)) -> dict[str, Any]:
    return {"data": {"user": _serialize_actor(actor)}}


@router.post("/logout", status_code=status.HTTP_200_OK)
def logout_customer(response: Response) -> dict[str, str]:
    response.delete_cookie(key="access_token")
    return {"status": "logged_out"}
