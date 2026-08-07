"""Tests for POST /sessions auth and tenant membership."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.dependencies import get_tenant_repository
from app.main import app
from tests.auth_helpers import make_es256_access_token

client = TestClient(app)

TENANT_ID = "11111111-1111-1111-1111-111111111111"
MEMBER_USER = "user-member-001"
OTHER_USER = "user-other-002"


def _auth_headers(user_id: str) -> dict[str, str]:
    token = make_es256_access_token(sub=user_id)
    return {"Authorization": f"Bearer {token}"}


class _FakeTenantRepository:
    def __init__(
        self,
        members: set[tuple[str, str]],
        *,
        onboarding_complete: bool = True,
    ) -> None:
        self._members = members
        self._onboarding_complete = onboarding_complete

    def is_tenant_member(self, auth_user_id: str, tenant_id: str) -> bool:
        return (auth_user_id, tenant_id) in self._members

    def is_onboarding_complete(self, tenant_id: str) -> bool:
        return self._onboarding_complete


def test_create_session_unauthorized() -> None:
    response = client.post("/sessions", json={"tenant_id": TENANT_ID})
    assert response.status_code == 401


def test_create_session_forbidden_non_member() -> None:
    fake_repo = _FakeTenantRepository(members={(MEMBER_USER, TENANT_ID)})
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    try:
        response = client.post(
            "/sessions",
            json={"tenant_id": TENANT_ID},
            headers=_auth_headers(OTHER_USER),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 403
    assert response.json()["detail"] == "You do not have access to this tenant"


def test_create_session_blocks_incomplete_onboarding() -> None:
    fake_repo = _FakeTenantRepository(
        members={(MEMBER_USER, TENANT_ID)},
        onboarding_complete=False,
    )
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    try:
        response = client.post(
            "/sessions",
            json={"tenant_id": TENANT_ID},
            headers=_auth_headers(MEMBER_USER),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 409
    detail = response.json()["detail"]
    assert detail["code"] == "ONBOARDING_INCOMPLETE"


def test_create_session_success_as_member() -> None:
    fake_repo = _FakeTenantRepository(members={(MEMBER_USER, TENANT_ID)})
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    try:
        response = client.post(
            "/sessions",
            json={"tenant_id": TENANT_ID},
            headers=_auth_headers(MEMBER_USER),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    body = response.json()
    assert body["session_id"]
    assert body["stage"] == "START"


def test_create_session_missing_tenant_id_returns_422() -> None:
    response = client.post("/sessions", json={}, headers=_auth_headers(MEMBER_USER))
    assert response.status_code == 422
