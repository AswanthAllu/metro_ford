from datetime import UTC, datetime, timedelta
from hashlib import sha256
import os
from uuid import uuid4

from fastapi.testclient import TestClient

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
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


def test_rsa_encrypted_login_registration_and_admin_create():
    import base64

    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding

    from app.seed.seed_data import seed_database

    session = _make_sqlite_session()
    seed_database(session)
    app.dependency_overrides[get_session] = lambda: session
    client = TestClient(app)
    try:
        pem = client.get("/api/auth/public-key").json()["public_key"]
        pub = serialization.load_pem_public_key(pem.encode("utf-8"))

        def enc(val: str) -> str:
            ct = pub.encrypt(
                val.encode("utf-8"),
                padding.OAEP(
                    mgf=padding.MGF1(algorithm=hashes.SHA256()),
                    algorithm=hashes.SHA256(),
                    label=None,
                ),
            )
            return base64.b64encode(ct).decode("utf-8")

        # 1. Encrypted customer registration
        reg = client.post(
            "/api/auth/register/customer",
            json={
                "full_name": "RSA Customer",
                "encrypted_email": enc("rsa.cust@example.com"),
                "encrypted_password": enc("RsaPass@2026"),
            },
        )
        assert reg.status_code == 201, reg.text

        # 2. Encrypted customer login
        c_login = client.post(
            "/api/auth/login",
            json={
                "encrypted_email": enc("rsa.cust@example.com"),
                "encrypted_password": enc("RsaPass@2026"),
            },
        )
        assert c_login.status_code == 200, c_login.text
        assert c_login.json()["data"]["user"]["email"] == "rsa.cust@example.com"

        # 3. Encrypted admin login + encrypted admin staff creation
        a_login = client.post(
            "/api/auth/login",
            json={
                "encrypted_email": enc("admin@metroford.com"),
                "encrypted_password": enc("Ford@2026!"),
            },
        )
        assert a_login.status_code == 200
        h_admin = {"Authorization": f"Bearer {a_login.json()['access_token']}"}

        staff_res = client.post(
            "/api/admin/users",
            headers=h_admin,
            json={
                "fullName": "RSA Staff",
                "roleId": "role_service_desk",
                "status": "ACTIVE",
                "encrypted_email": enc("rsa.staff@metroford.com"),
                "encrypted_password": enc("StaffRsa@2026"),
            },
        )
        assert staff_res.status_code == 201, staff_res.text

        # 4. New staff logs in with RSA-encrypted credentials
        s_login = client.post(
            "/api/auth/login",
            json={
                "encrypted_email": enc("rsa.staff@metroford.com"),
                "encrypted_password": enc("StaffRsa@2026"),
            },
        )
        assert s_login.status_code == 200
    finally:
        app.dependency_overrides.clear()
