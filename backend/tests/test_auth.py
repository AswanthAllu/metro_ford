import base64
from uuid import UUID, uuid4

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.api.auth import get_auth_service
from app.api.customers import get_current_customer
from app.config import Settings, get_settings
from app.db.session import get_session
from app.core.security import (
    check_needs_rehash,
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from app.db.models import Customer
from app.main import app
from app.services.auth import CustomerAuthService, rate_limiter


class InMemoryCustomerRepo:
    def __init__(self) -> None:
        self.by_id: dict[UUID, Customer] = {}
        self.by_email: dict[str, Customer] = {}

    def get_by_id(self, customer_id: UUID) -> Customer | None:
        return self.by_id.get(customer_id)

    def get_by_email(self, email: str) -> Customer | None:
        return self.by_email.get(email)

    def create(self, *, name: str, email: str | None, password_hash: str) -> Customer:
        customer = Customer(id=uuid4(), name=name, email=email, password_hash=password_hash)
        self.by_id[customer.id] = customer
        if email is not None:
            self.by_email[email] = customer
        return customer

    def update_password_hash(self, customer: Customer, password_hash: str) -> Customer:
        customer.password_hash = password_hash
        return customer

    def update_profile(
        self, customer: Customer, *, name: str | None = None, email: str | None = None
    ) -> Customer:
        if name is not None:
            customer.name = name
        if email is not None:
            customer.email = email
        return customer


def _test_settings() -> Settings:
    return Settings(
        database_url=SecretStr("postgresql+psycopg://user:pass@localhost:5432/testdb"),
        jwt_secret_key=SecretStr("test-secret-key-for-unit-tests-only"),
        login_rate_limit_attempts=2,
        login_rate_limit_window_seconds=60,
    )


def test_argon2id_hashing_uses_random_salt_and_verifies() -> None:
    h1 = hash_password("MyStrongPassword123")
    h2 = hash_password("MyStrongPassword123")
    assert h1 != h2
    assert h1.startswith("$argon2id$")
    assert verify_password("MyStrongPassword123", h1) is True
    assert verify_password("WrongPassword123", h1) is False
    assert check_needs_rehash(h1) is False


def test_register_login_and_profile_flow() -> None:
    rate_limiter.reset()
    repo = InMemoryCustomerRepo()
    settings = _test_settings()
    app.dependency_overrides[get_auth_service] = lambda: CustomerAuthService(repo, settings)
    app.dependency_overrides[get_settings] = lambda: settings
    client = TestClient(app)

    try:
        # Register with email
        resp = client.post(
            "/api/auth/register",
            json={"name": "Rahul Sharma", "email": "rahul@gmail.com", "password": "MyStrongPassword123"},
        )
        assert resp.status_code == 201
        body = resp.json()
        assert body["name"] == "Rahul Sharma"
        assert body["email"] == "rahul@gmail.com"
        assert "password_hash" not in body

        # Duplicate email rejected
        dup = client.post(
            "/api/auth/register",
            json={"name": "Other", "email": "rahul@gmail.com", "password": "MyStrongPassword123"},
        )
        assert dup.status_code == 409

        # Register without email allowed
        no_email = client.post(
            "/api/auth/register",
            json={"name": "Walk In", "password": "MyStrongPassword123"},
        )
        assert no_email.status_code == 201
        assert no_email.json()["email"] is None

        # Login succeeds and returns CUSTOMER JWT
        login_resp = client.post(
            "/api/auth/login",
            json={"email": "rahul@gmail.com", "password": "MyStrongPassword123"},
        )
        assert login_resp.status_code == 200
        token = login_resp.json()["access_token"]
        claims = decode_access_token(token, settings.jwt_secret_key.get_secret_value())
        assert claims["role"] == "CUSTOMER"
        assert claims["sub"] == body["id"]

        # Wrong password and unknown email return same generic 401
        bad_pw = client.post(
            "/api/auth/login",
            json={"email": "rahul@gmail.com", "password": "WrongPassword123"},
        )
        unknown = client.post(
            "/api/auth/login",
            json={"email": "nobody@gmail.com", "password": "MyStrongPassword123"},
        )
        assert bad_pw.status_code == 401
        assert unknown.status_code == 401
        assert bad_pw.json() == unknown.json()

        # Rate limit triggers on 4th attempt for same email
        rate_limit_resp = client.post(
            "/api/auth/login",
            json={"email": "rahul@gmail.com", "password": "WrongPassword123"},
        )
        assert rate_limit_resp.status_code == 429
    finally:
        app.dependency_overrides.clear()


def test_protected_customer_endpoint_requires_valid_customer_jwt() -> None:
    customer = Customer(id=uuid4(), name="Rahul", email="rahul@gmail.com", password_hash="x")
    app.dependency_overrides[get_current_customer] = lambda: customer
    client = TestClient(app)

    try:
        me = client.get("/api/customers/me")
        assert me.status_code == 200
        assert me.json() == {"id": str(customer.id), "name": "Rahul", "email": "rahul@gmail.com"}
    finally:
        app.dependency_overrides.clear()

    # Without get_current_customer override, missing token returns 401
    app.dependency_overrides[get_settings] = _test_settings
    app.dependency_overrides[get_session] = lambda: None
    try:
        unauth = client.get("/api/customers/me")
        assert unauth.status_code == 401
    finally:
        app.dependency_overrides.clear()


def test_rsa_encrypted_login_sets_httponly_cookie_and_authenticates() -> None:
    rate_limiter.reset()
    repo = InMemoryCustomerRepo()
    settings = _test_settings()
    app.dependency_overrides[get_auth_service] = lambda: CustomerAuthService(repo, settings)
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_settings] = lambda: settings
    client = TestClient(app)

    try:
        # Register customer
        reg = client.post(
            "/api/auth/register",
            json={"name": "Alice", "email": "alice@example.com", "password": "MyStrongPassword123"},
        )
        assert reg.status_code == 201

        # Fetch RSA public key
        pk_resp = client.get("/api/auth/public-key")
        assert pk_resp.status_code == 200
        pub_key = serialization.load_pem_public_key(pk_resp.json()["public_key"].encode("utf-8"))

        enc_email = base64.b64encode(
            pub_key.encrypt(
                b"alice@example.com",
                padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None),
            )
        ).decode("utf-8")
        enc_pw = base64.b64encode(
            pub_key.encrypt(
                b"MyStrongPassword123",
                padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None),
            )
        ).decode("utf-8")

        login_resp = client.post(
            "/api/auth/login",
            json={"encrypted_email": enc_email, "encrypted_password": enc_pw},
        )
        assert login_resp.status_code == 200
        assert "access_token=" in login_resp.headers.get("set-cookie", "")
        assert "httponly" in login_resp.headers.get("set-cookie", "").lower()

        # Logout clears cookie
        logout_resp = client.post("/api/auth/logout")
        assert logout_resp.status_code == 200
    finally:
        app.dependency_overrides.clear()
