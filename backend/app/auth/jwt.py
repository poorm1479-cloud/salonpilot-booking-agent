from __future__ import annotations

import os
from typing import Any

import jwt
from jwt.exceptions import InvalidTokenError as PyJWTInvalidTokenError


class InvalidTokenError(Exception):
    """Supabase JWT is missing, malformed, or invalid."""


def verify_supabase_access_token(token: str) -> str:
    """Verify a Supabase-issued access token and return auth.users id (sub)."""
    secret = os.getenv("SUPABASE_JWT_SECRET")
    if not secret:
        raise RuntimeError("SUPABASE_JWT_SECRET must be set in the environment")

    try:
        payload: dict[str, Any] = jwt.decode(
            token,
            secret,
            algorithms=["HS256"],
            audience="authenticated",
        )
    except PyJWTInvalidTokenError as exc:
        raise InvalidTokenError("Invalid access token") from exc

    sub = payload.get("sub")
    if not isinstance(sub, str) or not sub:
        raise InvalidTokenError("Token missing sub claim")
    return sub
