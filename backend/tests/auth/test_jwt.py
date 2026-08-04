"""Unit tests for Supabase JWKS JWT verification."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec

from app.auth.jwt import InvalidTokenError, verify_supabase_access_token
from tests.auth_helpers import TEST_KID, install_jwks_mock, make_es256_access_token


@pytest.fixture(autouse=True)
def _mock_jwks(monkeypatch: pytest.MonkeyPatch) -> None:
    install_jwks_mock(monkeypatch)


def test_verify_valid_es256_token() -> None:
    token = make_es256_access_token(sub="user-abc-123")
    assert verify_supabase_access_token(token) == "user-abc-123"


def test_verify_rejects_invalid_signature() -> None:
    token = make_es256_access_token(sub="user-abc-123")
    parts = token.split(".")
    tampered = f"{parts[0]}.{parts[1]}.invalidsignature"
    with pytest.raises(InvalidTokenError, match="Invalid access token"):
        verify_supabase_access_token(tampered)


def test_verify_rejects_expired_token() -> None:
    expired = datetime.now(timezone.utc) - timedelta(minutes=5)
    token = make_es256_access_token(sub="user-abc-123", exp=expired)
    with pytest.raises(InvalidTokenError, match="Invalid access token"):
        verify_supabase_access_token(token)


def test_verify_rejects_wrong_audience() -> None:
    token = make_es256_access_token(sub="user-abc-123", aud="service_role")
    with pytest.raises(InvalidTokenError, match="Invalid access token"):
        verify_supabase_access_token(token)


def test_verify_rejects_token_signed_with_different_key() -> None:
    other_private_key = ec.generate_private_key(ec.SECP256R1())
    token = jwt.encode(
        {
            "sub": "user-abc-123",
            "aud": "authenticated",
            "exp": int((datetime.now(timezone.utc) + timedelta(hours=1)).timestamp()),
        },
        other_private_key,
        algorithm="ES256",
        headers={"kid": TEST_KID},
    )
    with pytest.raises(InvalidTokenError, match="Invalid access token"):
        verify_supabase_access_token(token)
