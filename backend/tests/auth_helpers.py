"""Shared helpers for JWKS-based JWT tests (no network calls)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

import jwt
from cryptography.hazmat.primitives.asymmetric import ec

TEST_KID = "test-es256-kid"

_PRIVATE_KEY = ec.generate_private_key(ec.SECP256R1())
_PUBLIC_KEY = _PRIVATE_KEY.public_key()


def install_jwks_mock(monkeypatch) -> None:
    """Patch app.auth.jwt to use the local ES256 public key instead of fetching JWKS."""
    import app.auth.jwt as jwt_module

    monkeypatch.setenv("SUPABASE_URL", "https://test-project.supabase.co")
    jwt_module._jwks_client = None

    class _MockSigningKey:
        key = _PUBLIC_KEY

    mock_client = MagicMock()
    mock_client.get_signing_key_from_jwt.return_value = _MockSigningKey()
    monkeypatch.setattr(jwt_module, "_get_jwks_client", lambda: mock_client)


def make_es256_access_token(
    *,
    sub: str,
    aud: str = "authenticated",
    exp: datetime | None = None,
    signing_key=_PRIVATE_KEY,
    kid: str = TEST_KID,
) -> str:
    now = datetime.now(timezone.utc)
    payload: dict[str, str | int] = {
        "sub": sub,
        "aud": aud,
        "role": "authenticated",
        "iat": int(now.timestamp()),
        "exp": int((exp or (now + timedelta(hours=1))).timestamp()),
    }
    return jwt.encode(
        payload,
        signing_key,
        algorithm="ES256",
        headers={"kid": kid},
    )
