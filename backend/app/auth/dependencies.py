from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.auth.jwt import InvalidTokenError, verify_supabase_access_token

_bearer = HTTPBearer(auto_error=False)


def get_optional_auth_user_id(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
) -> str | None:
    """Return verified auth user id when a Bearer token is present.

    Missing credentials are allowed (anonymous). A present but invalid token
    still returns 401 so clients cannot spoof identity with junk tokens.
    """
    if credentials is None or credentials.scheme.lower() != "bearer":
        return None
    try:
        return verify_supabase_access_token(credentials.credentials)
    except InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
        ) from exc


def get_current_auth_user_id(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
) -> str:
    auth_user_id = get_optional_auth_user_id(credentials)
    if auth_user_id is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Authorization header",
        )
    return auth_user_id
