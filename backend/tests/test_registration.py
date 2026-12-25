from datetime import UTC, datetime, timedelta
from hashlib import sha256
import os
from uuid import uuid4

from fastapi.testclient import TestClient

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://postgres:postgres@localhost:5432/metro_ford")
os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key-for-mvp-unification-32-chars")

from app.core.security import hash_password  # noqa: E402
from app.db.models import User, UserInvitation  # noqa: E402
from app.db.session import get_session  # noqa: E402
from app.main import app  # noqa: E402
from tests.test_mvp_unification import _make_sqlite_session  # noqa: E402


def test_customer_registration_assigns_customer_and_rejects_duplicates():
    session = _make_sqlite_session()
    app.dependency_overrides[get_session] = lambda: session
    client = TestClient(app)
    try:
        res = client.post(
            "/api/auth/register/customer",
            json={
                "full_name": "Neha Kapoor",
                "email": "neha.kapoor@example.com",
                "password": "StrongPassword123",
                "role": "ADMIN",
            },
        )
        assert res.status_code == 201
        assert res.json()["data"]["role"] == "CUSTOMER"

        dup = client.post(
            "/api/auth/register/customer",
            json={
                "full_name": "Neha Kapoor",
                "email": "neha.kapoor@example.com",
                "password": "StrongPassword123",
            },
        )
        assert dup.status_code == 409
    finally:
        app.dependency_overrides.clear()


def test_staff_registration_requires_valid_single_use_invitation():
    session = _make_sqlite_session()
    raw_token = "invite-token-secure-12345"
    session.add(
        User(
            id=uuid4(),
            name="Admin User",
            email="admin@metroford.com",
            username="admin",
            password_hash=hash_password("Ford@2026!"),
            role="ADMIN",
            is_active=True,
        )
    )
    session.add(
        UserInvitation(
            id=uuid4(),
            email="ravi.staff@metroford.com",
            full_name="Ravi Kumar",
            role="SERVICE_MANAGER",
            token_hash=sha256(raw_token.encode("utf-8")).hexdigest(),
            expires_at=datetime.now(UTC).replace(tzinfo=None) + timedelta(hours=24),
        )
    )
    session.commit()

    app.dependency_overrides[get_session] = lambda: session
    client = TestClient(app)
    try:
        login_res = client.post(
            "/api/auth/login",
            json={"identifier": "admin@metroford.com", "password": "Ford@2026!"},
        )
        assert login_res.status_code == 200

        # Invalid token rejected
        bad = client.post(
            "/api/auth/register/staff",
            json={
                "full_name": "Ravi Kumar",
                "email": "ravi.staff@metroford.com",
                "invitation_token": "wrong-token-12345",
                "password": "StaffPassword123",
            },
        )
        assert bad.status_code == 400

        # Valid single-use token succeeds with pre-assigned role
        ok = client.post(
            "/api/auth/register/staff",
            json={
                "full_name": "Ravi Kumar",
                "email": "ravi.staff@metroford.com",
                "invitation_token": raw_token,
                "password": "StaffPassword123",
            },
        )
        assert ok.status_code == 201
        assert ok.json()["data"]["role"] == "SERVICE_MANAGER"

        # Reuse of token rejected
        reuse = client.post(
            "/api/auth/register/staff",
            json={
                "full_name": "Ravi Kumar",
                "email": "ravi.staff@metroford.com",
                "invitation_token": raw_token,
                "password": "StaffPassword123",
            },
        )
        assert reuse.status_code == 409
    finally:
        app.dependency_overrides.clear()
