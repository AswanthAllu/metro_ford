from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.agents.config import is_vertex_configured
from app.config import Settings, get_settings
from app.db.session import get_session
from app.services.health import check_readiness

router = APIRouter()


class HealthResponse(BaseModel):
    ok: bool
    service: str
    database: str
    ai_configured: bool = Field(serialization_alias="aiConfigured")
    version: str


@router.get(
    "/health",
    response_model=HealthResponse,
    responses={503: {"description": "Database is unavailable"}},
)
def health(
    session: Annotated[Session, Depends(get_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> HealthResponse:
    try:
        check_readiness(session)
    except SQLAlchemyError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database is unavailable",
        ) from exc
    return HealthResponse(
        ok=True,
        service="metro-ford-api",
        database="connected",
        ai_configured=is_vertex_configured(settings)
        or bool(settings.gemini_api_key and settings.gemini_api_key.get_secret_value()),
        version="0.1.0",
    )
