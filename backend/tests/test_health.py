from unittest.mock import Mock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from sqlalchemy.exc import OperationalError

from app.config import Settings, get_settings
from app.db.session import get_session
from app.main import app, validation_exception_handler


@pytest.fixture
def client():
    settings = Settings(
        database_url="postgresql+psycopg://user:password@localhost/ford_service",
        gemini_api_key=None,
        _env_file=None,
    )
    session = Mock()
    session.execute.return_value.scalar_one.return_value = 1
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_session] = lambda: session
    with TestClient(app) as test_client:
        yield test_client, session
    app.dependency_overrides.clear()


def test_health_reports_ready_and_documentation_is_available(client):
    test_client, session = client
    response = test_client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {
        "ok": True,
        "service": "metro-ford-api",
        "database": "connected",
        "aiConfigured": False,
        "version": "0.1.0",
    }
    session.execute.assert_called_once()
    assert test_client.get("/docs").status_code == 200
    assert "/api/health" in test_client.get("/openapi.json").json()["paths"]


def test_database_failure_returns_safe_service_unavailable(client):
    test_client, session = client
    session.execute.side_effect = OperationalError("SELECT 1", {}, Exception("secret-password"))
    response = test_client.get("/api/health")
    assert response.status_code == 503
    assert response.json() == {"error": {"code": 503, "message": "Database is unavailable"}}
    assert "secret-password" not in response.text


def test_missing_route_has_error_envelope(client):
    test_client, _ = client
    response = test_client.get("/not-found")
    assert response.status_code == 404
    assert response.json() == {"error": {"code": 404, "message": "Not Found"}}


def test_request_validation_uses_error_envelope():
    test_app = FastAPI()
    test_app.add_exception_handler(RequestValidationError, validation_exception_handler)

    @test_app.get("/validate")
    def validate(quantity: int):
        return {"quantity": quantity}

    response = TestClient(test_app).get("/validate", params={"quantity": "invalid"})
    assert response.status_code == 422
    assert response.json()["error"]["message"] == "Request validation failed"
    assert response.json()["error"]["details"][0]["location"] == ["query", "quantity"]


@pytest.mark.parametrize("url", ["mysql://localhost/db", "postgresql+psycopg://localhost", "sqlite://"])
def test_rejects_unsupported_or_missing_database(url):
    with pytest.raises(ValidationError):
        Settings(database_url=url, _env_file=None)


def test_accepts_sqlite_and_defaults_to_local_db(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    default_settings = Settings(_env_file=None)
    assert default_settings.database_url.get_secret_value().startswith("sqlite:///")

    explicit_sqlite = Settings(database_url="sqlite:///test.db", _env_file=None)
    assert explicit_sqlite.database_url.get_secret_value() == "sqlite:///test.db"


def test_invalid_database_url_is_hidden_in_errors():
    with pytest.raises(ValidationError) as error:
        Settings(database_url="secret-invalid-url", _env_file=None)
    assert "secret-invalid-url" not in str(error.value)
