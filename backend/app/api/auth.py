from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.core.security import decrypt_rsa_oaep, get_rsa_public_key_pem
from app.db.session import get_session
from app.repositories.customer import CustomerRepository
from app.services.auth import CustomerAuthService

router = APIRouter(prefix="/api/auth", tags=["auth"])


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=150)
    email: EmailStr | None = None
    password: str = Field(min_length=8, max_length=128)


class CustomerResponse(BaseModel):
    id: UUID
    name: str
    email: str | None


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr | None = None
    password: str | None = Field(default=None, min_length=1, max_length=128)
    encrypted_email: str | None = None
    encrypted_password: str | None = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class PublicKeyResponse(BaseModel):
    public_key: str


def get_auth_service(
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> CustomerAuthService:
    return CustomerAuthService(CustomerRepository(session), settings)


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


@router.post("/login", response_model=TokenResponse, status_code=status.HTTP_200_OK)
def login_customer(
    payload: LoginRequest,
    request: Request,
    response: Response,
    service: CustomerAuthService = Depends(get_auth_service),
    settings: Settings = Depends(get_settings),
) -> TokenResponse:
    if payload.encrypted_email and payload.encrypted_password:
        try:
            email = decrypt_rsa_oaep(payload.encrypted_email)
            password = decrypt_rsa_oaep(payload.encrypted_password)
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid encrypted credentials.",
            ) from exc
    elif payload.email and payload.password:
        email = str(payload.email)
        password = payload.password
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide either encrypted_email/encrypted_password or email/password.",
        )

    client_host = request.client.host if request.client else "unknown"
    token = service.login(
        email=email,
        password=password,
        client_key=client_host,
    )
    response.set_cookie(
        key="access_token",
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        max_age=settings.jwt_expire_minutes * 60,
    )
    return TokenResponse(access_token=token)


@router.post("/logout", status_code=status.HTTP_200_OK)
def logout_customer(response: Response) -> dict[str, str]:
    response.delete_cookie(key="access_token")
    return {"status": "logged_out"}
