from functools import lru_cache

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore", hide_input_in_errors=True
    )

    allow_sqlite_fallback: bool = False
    database_url: SecretStr
    gemini_api_key: SecretStr | None = None
    vertex_project_id: str | None = None
    vertex_location: str = "us-central1"
    vertex_model: str = "gemini-3.5-flash-lite"
    jwt_secret_key: SecretStr | None = None
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60
    login_rate_limit_attempts: int = 5
    login_rate_limit_window_seconds: int = 60
    cookie_secure: bool = False
    general_service_daily_capacity: int = 20
    repair_daily_capacity: int = 5
    booking_window_days: int = 3
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    @field_validator("database_url")
    @classmethod
    def validate_database_url(cls, value: SecretStr, info) -> SecretStr:
        try:
            url = make_url(value.get_secret_value())
        except ArgumentError as exc:
            raise ValueError("DATABASE_URL must be a valid SQLAlchemy connection URL") from exc
        if url.drivername == "sqlite":
            # Only allow sqlite when explicitly opted in via ALLOW_SQLITE_FALLBACK=true
            if info.data.get("allow_sqlite_fallback"):
                return value
            raise ValueError("DATABASE_URL must be a PostgreSQL connection URL")
        if url.drivername != "postgresql+psycopg" or not url.database:
            raise ValueError("DATABASE_URL must use postgresql+psycopg and include a database name")
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()
