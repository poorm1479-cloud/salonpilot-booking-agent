"""Tests for POST /debug/turn auth and tenant membership."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.dependencies import get_tenant_repository
from app.main import app
from tests.auth_helpers import make_es256_access_token

client = TestClient(app)

TENANT_ID = "22222222-2222-2222-2222-222222222222"
MEMBER_USER = "user-debug-member"
OTHER_USER = "user-debug-other"

EXPECTED_TURN_KEYS = {
    "turn_meta",
    "user_input",
    "nlu",
    "decision",
    "action",
    "state",
    "message",
    "performance",
}


def _auth_headers(user_id: str) -> dict[str, str]:
    token = make_es256_access_token(sub=user_id)
    return {"Authorization": f"Bearer {token}"}


class _FakeTenantRepository:
    def __init__(self, members: set[tuple[str, str]]) -> None:
        self._members = members

    def is_tenant_member(self, auth_user_id: str, tenant_id: str) -> bool:
        return (auth_user_id, tenant_id) in self._members

    def is_onboarding_complete(self, tenant_id: str) -> bool:
        return True


def _create_authenticated_session(user_id: str) -> str:
    fake_repo = _FakeTenantRepository(members={(MEMBER_USER, TENANT_ID)})
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    try:
        response = client.post(
            "/sessions",
            json={"tenant_id": TENANT_ID},
            headers=_auth_headers(user_id),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    return response.json()["session_id"]


def test_debug_turn_unauthorized() -> None:
    session_id = _create_authenticated_session(MEMBER_USER)
    response = client.post(
        "/debug/turn",
        json={"session_id": session_id, "text": "hello"},
    )
    assert response.status_code == 401


def test_debug_turn_forbidden_non_member() -> None:
    session_id = _create_authenticated_session(MEMBER_USER)
    fake_repo = _FakeTenantRepository(members={(MEMBER_USER, TENANT_ID)})
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    try:
        response = client.post(
            "/debug/turn",
            json={"session_id": session_id, "text": "hello"},
            headers=_auth_headers(OTHER_USER),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 403
    assert response.json()["detail"] == "You do not have access to this tenant"


def test_debug_turn_success_as_member() -> None:
    session_id = _create_authenticated_session(MEMBER_USER)
    fake_repo = _FakeTenantRepository(members={(MEMBER_USER, TENANT_ID)})
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    try:
        response = client.post(
            "/debug/turn",
            json={"session_id": session_id, "text": "I'd like to book a haircut"},
            headers=_auth_headers(MEMBER_USER),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    body = response.json()
    assert EXPECTED_TURN_KEYS.issubset(body.keys())
    assert body["turn_meta"]["session_id"] == session_id
    assert body["user_input"]["raw_text"] == "I'd like to book a haircut"
    assert body["performance"]["persist_deferred"] is True


def test_debug_turn_invalid_session_returns_404_before_membership() -> None:
    fake_repo = _FakeTenantRepository(members=set())
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    try:
        response = client.post(
            "/debug/turn",
            json={
                "session_id": "00000000-0000-0000-0000-000000000000",
                "text": "hello",
            },
            headers=_auth_headers(OTHER_USER),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 404


def test_debug_turn_without_session_id_rejected() -> None:
    response = client.post(
        "/debug/turn",
        json={"text": "I'd like to book a haircut"},
        headers=_auth_headers(MEMBER_USER),
    )
    assert response.status_code == 422


def test_debug_turn_empty_text() -> None:
    session_id = _create_authenticated_session(MEMBER_USER)
    fake_repo = _FakeTenantRepository(members={(MEMBER_USER, TENANT_ID)})
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    try:
        response = client.post(
            "/debug/turn",
            json={"session_id": session_id, "text": "   "},
            headers=_auth_headers(MEMBER_USER),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 422
