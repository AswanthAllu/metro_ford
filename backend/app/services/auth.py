from collections import defaultdict
from time import monotonic

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError

from app.config import Settings
from app.core.security import (
    check_needs_rehash,
    create_access_token,
    hash_password,
    verify_password,
)
from app.db.models import Customer
from app.repositories.customer import CustomerRepository


class LoginRateLimiter:
    """In-memory sliding-window rate limiter for login attempts."""

    def __init__(self) -> None:
        self._attempts: dict[str, list[float]] = defaultdict(list)

    def check_and_record(self, key: str, max_attempts: int, window_seconds: int) -> None:
        now = monotonic()
        cutoff = now - window_seconds
        recent = [ts for ts in self._attempts[key] if ts > cutoff]
        if len(recent) >= max_attempts:
            self._attempts[key] = recent
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many login attempts. Please try again later.",
            )
        recent.append(now)
        self._attempts[key] = recent

    def reset(self) -> None:
        self._attempts.clear()


rate_limiter = LoginRateLimiter()


def validate_password_strength(password: str) -> None:
    if len(password) < 8 or len(password) > 128:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Password must be between 8 and 128 characters.",
        )
    has_upper = any(ch.isupper() for ch in password)
    has_lower = any(ch.islower() for ch in password)
    has_digit = any(ch.isdigit() for ch in password)
    if not (has_upper and has_lower and has_digit):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Password must include uppercase, lowercase, and numeric characters.",
        )


class CustomerAuthService:
    def __init__(self, repo: CustomerRepository, settings: Settings) -> None:
        self._repo = repo
        self._settings = settings

    def register(self, *, name: str, email: str | None, password: str) -> Customer:
        validate_password_strength(password)
        normalized_email = email.strip().lower() if email else None
        if normalized_email and self._repo.get_by_email(normalized_email) is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Email is already registered.",
            )

        encoded_hash = hash_password(password)
        try:
            return self._repo.create(
                name=name.strip(),
                email=normalized_email,
                password_hash=encoded_hash,
            )
        except IntegrityError as exc:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Email is already registered.",
            ) from exc

    def login(self, *, email: str, password: str, client_key: str) -> str:
        normalized_email = email.strip().lower()
        rate_limiter.check_and_record(
            f"{client_key}:{normalized_email}",
            self._settings.login_rate_limit_attempts,
            self._settings.login_rate_limit_window_seconds,
        )

        customer = self._repo.get_by_email(normalized_email)
        if customer is None or not verify_password(password, customer.password_hash):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid email or password.",
            )

        if check_needs_rehash(customer.password_hash):
            self._repo.update_password_hash(customer, hash_password(password))

        secret = (
            self._settings.jwt_secret_key.get_secret_value()
            if self._settings.jwt_secret_key is not None
            else None
        )
        if not secret:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="JWT secret key is not configured.",
            )

        return create_access_token(
            subject=customer.id,
            role="CUSTOMER",
            secret_key=secret,
            algorithm=self._settings.jwt_algorithm,
            expires_minutes=self._settings.jwt_expire_minutes,
        )
