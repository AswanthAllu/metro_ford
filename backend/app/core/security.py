import base64
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from typing import Any
from uuid import UUID

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

_password_hasher = PasswordHasher()


def hash_password(password: str) -> str:
    """Hash a plaintext password using Argon2id with a random salt."""
    return _password_hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    """Verify a plaintext password against an encoded Argon2id hash."""
    try:
        return _password_hasher.verify(password_hash, password)
    except (VerifyMismatchError, InvalidHashError):
        return False


def check_needs_rehash(password_hash: str) -> bool:
    """Return True if the stored hash should be rehashed with current parameters."""
    return _password_hasher.check_needs_rehash(password_hash)


def create_access_token(
    subject: str | UUID,
    role: str,
    secret_key: str,
    algorithm: str = "HS256",
    expires_minutes: int = 60,
) -> str:
    """Create a signed JWT access token with subject and server-assigned role."""
    now = datetime.now(UTC)
    payload: dict[str, Any] = {
        "sub": str(subject),
        "role": role,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=expires_minutes)).timestamp()),
    }
    return jwt.encode(payload, secret_key, algorithm=algorithm)


def decode_access_token(
    token: str,
    secret_key: str,
    algorithm: str = "HS256",
) -> dict[str, Any]:
    """Decode and validate a JWT access token."""
    return jwt.decode(token, secret_key, algorithms=[algorithm])


@lru_cache(maxsize=1)
def _get_rsa_private_key() -> rsa.RSAPrivateKey:
    """Generate and cache an RSA-2048 private key for login payload decryption."""
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


def get_rsa_public_key_pem() -> str:
    """Return the RSA public key in PEM format for frontend encryption."""
    public_key = _get_rsa_private_key().public_key()
    return public_key.public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode("utf-8")


def decrypt_rsa_oaep(ciphertext_b64: str) -> str:
    """Decrypt a base64-encoded RSA-OAEP (SHA-256) ciphertext using the private key."""
    ciphertext = base64.b64decode(ciphertext_b64)
    plaintext = _get_rsa_private_key().decrypt(
        ciphertext,
        padding.OAEP(
            mgf=padding.MGF1(algorithm=hashes.SHA256()),
            algorithm=hashes.SHA256(),
            label=None,
        ),
    )
    return plaintext.decode("utf-8")
