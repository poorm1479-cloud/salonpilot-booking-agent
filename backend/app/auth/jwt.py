from __future__ import annotations

import os
from typing import Any

import jwt
from jwt import PyJWKClient
from jwt.exceptions import InvalidTokenError as PyJWTInvalidTokenError
from jwt.exceptions import PyJWKClientError

_jwks_client: PyJWKClient | None = None


class InvalidTokenError(Exception):
    """Supabase JWT is missing, malformed, or invalid."""


def _get_jwks_client() -> PyJWKClient:
    global _jwks_client
    if _jwks_client is None:
        supabase_url = os.getenv("SUPABASE_URL")
        if not supabase_url:
            raise RuntimeError("SUPABASE_URL must be set in the environment")
        jwks_url = f"{supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"
        # PyJWKClient caches fetched JWKS keys internally (cache_keys=True by default).
        _jwks_client = PyJWKClient(jwks_url, cache_keys=True)
    return _jwks_client


def verify_supabase_access_token(token: str) -> str:
    """Verify a Supabase-issued access token and return auth.users id (sub)."""
    try:
        signing_key = _get_jwks_client().get_signing_key_from_jwt(token)
        payload: dict[str, Any] = jwt.decode(
            token,
            signing_key.key,
            algorithms=["ES256", "RS256"],
            audience="authenticated",
        )
    except (PyJWTInvalidTokenError, PyJWKClientError) as exc:
        raise InvalidTokenError("Invalid access token") from exc

    sub = payload.get("sub")
    if not isinstance(sub, str) or not sub:
        raise InvalidTokenError("Token missing sub claim")
    return sub
