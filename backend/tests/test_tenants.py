"""Tests for POST /tenants (Places-backed salon signup)."""

from __future__ import annotations

import os
import uuid
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from postgrest.exceptions import APIError

from app.auth.dependencies import get_current_auth_user_id
from app.db.places_client import PlaceDetails, PlaceLookupError
from app.db.tenant_repository import TenantCreationError, TenantRepository
from app.db.timezone_resolver import TimezoneResolutionError
from app.dependencies import get_tenant_repository
from app.main import app
from tests.auth_helpers import make_es256_access_token
from tests.conftest import integration

client = TestClient(app)

CHICAGO_LAT = 41.8781
CHICAGO_LNG = -87.6298
CHICAGO_PLACE_ID = "ChIJ7cv00DwsDogRAMDACa2m4K8"


def _auth_headers(user_id: str | None = None) -> dict[str, str]:
    sub = user_id or str(uuid.uuid4())
    token = make_es256_access_token(sub=sub)
    return {"Authorization": f"Bearer {token}"}


def _mock_place() -> PlaceDetails:
    return PlaceDetails(
        place_id=CHICAGO_PLACE_ID,
        name="Mock Salon Chicago",
        formatted_address="123 Main St, Chicago, IL",
        lat=CHICAGO_LAT,
        lng=CHICAGO_LNG,
    )


class _FakeTenantRepository:
    def __init__(self) -> None:
        self.calls: list[dict[str, str]] = []

    def create_salon_tenant(self, **kwargs: str) -> object:
        from app.db.tenant_repository import CreatedTenant

        self.calls.append(kwargs)
        return CreatedTenant(
            tenant_id="tenant-test-1",
            staff_id="staff-test-1",
            name=kwargs["name"],
            address=kwargs["address"],
            timezone=kwargs["timezone"],
        )


def test_create_tenant_missing_auth():
    response = client.post("/tenants", json={"place_id": CHICAGO_PLACE_ID})
    assert response.status_code == 401


def test_create_tenant_invalid_auth():
    response = client.post(
        "/tenants",
        json={"place_id": CHICAGO_PLACE_ID},
        headers={"Authorization": "Bearer not-a-real-token"},
    )
    assert response.status_code == 401


@patch("app.api.tenants.fetch_place_details", return_value=_mock_place())
def test_create_tenant_success_resolves_timezone_locally(mock_fetch):
    fake_repo = _FakeTenantRepository()
    app.dependency_overrides[get_current_auth_user_id] = lambda: "user-abc"
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    try:
        response = client.post(
            "/tenants",
            json={"place_id": CHICAGO_PLACE_ID},
            headers=_auth_headers("user-abc"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    body = response.json()
    assert body["tenant_id"] == "tenant-test-1"
    assert body["staff_id"] == "staff-test-1"
    assert body["name"] == "Mock Salon Chicago"
    assert body["address"] == "123 Main St, Chicago, IL"
    assert body["timezone"] == "America/Chicago"
    assert len(fake_repo.calls) == 1
    mock_fetch.assert_called_once_with(CHICAGO_PLACE_ID)


@patch(
    "app.api.tenants.fetch_place_details",
    side_effect=PlaceLookupError("invalid place_id"),
)
def test_create_tenant_invalid_place_id_returns_422(mock_fetch):
    fake_repo = _FakeTenantRepository()
    app.dependency_overrides[get_current_auth_user_id] = lambda: "user-abc"
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    try:
        response = client.post(
            "/tenants",
            json={"place_id": "bad-place-id"},
            headers=_auth_headers("user-abc"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 422
    assert fake_repo.calls == []
    mock_fetch.assert_called_once()


@patch("app.api.tenants.fetch_place_details", return_value=_mock_place())
@patch(
    "app.api.tenants.resolve_timezone",
    side_effect=TimezoneResolutionError("no tz"),
)
def test_create_tenant_timezone_resolution_failure_returns_422(
    mock_tz,
    mock_fetch,
):
    fake_repo = _FakeTenantRepository()
    app.dependency_overrides[get_current_auth_user_id] = lambda: "user-abc"
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    try:
        response = client.post(
            "/tenants",
            json={"place_id": CHICAGO_PLACE_ID},
            headers=_auth_headers("user-abc"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 422
    assert fake_repo.calls == []


@patch("app.api.tenants.fetch_place_details", return_value=_mock_place())
def test_create_tenant_db_failure_does_not_orphan_via_repository(mock_fetch):
    class _FailingRepo:
        def create_salon_tenant(self, **kwargs: str) -> object:
            raise TenantCreationError("simulated failure")

    app.dependency_overrides[get_current_auth_user_id] = lambda: "user-abc"
    app.dependency_overrides[get_tenant_repository] = lambda: _FailingRepo()
    try:
        response = client.post(
            "/tenants",
            json={"place_id": CHICAGO_PLACE_ID},
            headers=_auth_headers("user-abc"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 500
    mock_fetch.assert_called_once()


@integration
@patch("app.api.tenants.fetch_place_details", return_value=_mock_place())
def test_create_tenant_integration_default_staff(
    mock_fetch,
    supabase_client,
):
    suffix = uuid.uuid4().hex[:8]
    email = f"tenant-test-{suffix}@example.com"
    created_user = supabase_client.auth.admin.create_user(
        {
            "email": email,
            "password": "TestPassword123!",
            "email_confirm": True,
        }
    )
    owner_id = created_user.user.id
    repo = TenantRepository(supabase_client)

    try:
        supabase_client.rpc(
            "create_salon_tenant",
            {
                "p_owner_auth_user_id": "00000000-0000-0000-0000-000000000000",
                "p_name": "__probe__",
                "p_address": "",
                "p_timezone": "UTC",
                "p_staff_display_name": "Owner",
            },
        ).execute()
    except APIError as exc:
        if exc.code == "PGRST202":
            pytest.skip(
                "Migration 20250802000007 not applied on this Supabase instance "
                "(create_salon_tenant RPC missing)"
            )

    app.dependency_overrides[get_current_auth_user_id] = lambda: owner_id
    app.dependency_overrides[get_tenant_repository] = lambda: repo
    try:
        response = client.post(
            "/tenants",
            json={"place_id": CHICAGO_PLACE_ID},
            headers=_auth_headers(owner_id),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200, response.text
    tenant_id = response.json()["tenant_id"]

    from app.db.booking_repository import BookingRepository

    booking_repo = BookingRepository(supabase_client)
    staff = booking_repo.get_default_staff(tenant_id)
    assert staff is not None
    assert staff.name.strip()

    supabase_client.table("tenant_members").delete().eq("tenant_id", tenant_id).execute()
    supabase_client.table("staff").delete().eq("tenant_id", tenant_id).execute()
    supabase_client.table("tenants").delete().eq("id", tenant_id).execute()
    supabase_client.auth.admin.delete_user(owner_id)


MANUAL_PAYLOAD = {
    "salon_name": "Manual Salon",
    "address": "456 Oak St, Chicago, IL",
    "zip_code": "60601",
}


@patch("app.api.tenants.resolve_timezone_from_zip", return_value="America/Chicago")
def test_create_tenant_manual_zip_resolves_timezone(mock_zip_tz):
    fake_repo = _FakeTenantRepository()
    app.dependency_overrides[get_current_auth_user_id] = lambda: "user-manual"
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    try:
        response = client.post(
            "/tenants",
            json=MANUAL_PAYLOAD,
            headers=_auth_headers("user-manual"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    body = response.json()
    assert body["timezone"] == "America/Chicago"
    assert body["timezone_source"] == "zip_resolved"
    assert fake_repo.calls[0]["timezone"] == "America/Chicago"
    mock_zip_tz.assert_called_once_with("60601")


@patch(
    "app.api.tenants.resolve_timezone_from_zip",
    side_effect=TimezoneResolutionError("No location found for postal code '00000' in US"),
)
def test_create_tenant_manual_invalid_zip_returns_422(mock_zip_tz):
    fake_repo = _FakeTenantRepository()
    app.dependency_overrides[get_current_auth_user_id] = lambda: "user-manual"
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    try:
        response = client.post(
            "/tenants",
            json={**MANUAL_PAYLOAD, "zip_code": "00000"},
            headers=_auth_headers("user-manual"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 422
    assert fake_repo.calls == []
    mock_zip_tz.assert_called_once()


@patch("app.api.tenants.resolve_timezone_from_zip", return_value="America/Chicago")
def test_create_tenant_manual_valid_timezone_override(mock_zip_tz, caplog):
    import logging

    fake_repo = _FakeTenantRepository()
    app.dependency_overrides[get_current_auth_user_id] = lambda: "user-manual"
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    caplog.set_level(logging.INFO, logger="app.api.tenants")
    try:
        response = client.post(
            "/tenants",
            json={
                **MANUAL_PAYLOAD,
                "confirmed_timezone": "America/New_York",
            },
            headers=_auth_headers("user-manual"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    body = response.json()
    assert body["timezone"] == "America/New_York"
    assert body["timezone_source"] == "user_override"
    assert fake_repo.calls[0]["timezone"] == "America/New_York"
    assert "Manual tenant timezone override" in caplog.text
    assert "America/Chicago" in caplog.text
    assert "America/New_York" in caplog.text


@patch("app.api.tenants.resolve_timezone_from_zip", return_value="America/Chicago")
def test_create_tenant_manual_invalid_confirmed_timezone_returns_422(mock_zip_tz):
    fake_repo = _FakeTenantRepository()
    app.dependency_overrides[get_current_auth_user_id] = lambda: "user-manual"
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    try:
        response = client.post(
            "/tenants",
            json={
                **MANUAL_PAYLOAD,
                "confirmed_timezone": "Not/AZone",
            },
            headers=_auth_headers("user-manual"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 422
    assert fake_repo.calls == []
    mock_zip_tz.assert_called_once()


def test_create_tenant_rejects_legacy_client_timezone_field():
    fake_repo = _FakeTenantRepository()
    app.dependency_overrides[get_current_auth_user_id] = lambda: "user-manual"
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    try:
        response = client.post(
            "/tenants",
            json={
                "salon_name": "Legacy Salon",
                "address": "123 Main",
                "timezone": "America/Los_Angeles",
            },
            headers=_auth_headers("user-manual"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 422
    assert fake_repo.calls == []


SERPAPI_TENANT_PAYLOAD = {
    "salon_name": "SerpApi Salon",
    "address": "789 Lake St, Chicago, IL",
    "lat": CHICAGO_LAT,
    "lng": CHICAGO_LNG,
    "google_place_id": "ChIJserpapi123",
}


@patch("app.api.tenants.fetch_place_details")
def test_create_tenant_from_lat_lng_skips_place_details(mock_fetch):
    fake_repo = _FakeTenantRepository()
    app.dependency_overrides[get_current_auth_user_id] = lambda: "user-serpapi"
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    try:
        response = client.post(
            "/tenants",
            json=SERPAPI_TENANT_PAYLOAD,
            headers=_auth_headers("user-serpapi"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    body = response.json()
    assert body["name"] == "SerpApi Salon"
    assert body["address"] == "789 Lake St, Chicago, IL"
    assert body["timezone"] == "America/Chicago"
    assert fake_repo.calls[0]["name"] == "SerpApi Salon"
    assert fake_repo.calls[0]["google_place_id"] == "ChIJserpapi123"
    mock_fetch.assert_not_called()


@patch("app.api.tenants.fetch_place_details")
def test_create_tenant_lat_lng_requires_name_and_address(mock_fetch):
    fake_repo = _FakeTenantRepository()
    app.dependency_overrides[get_current_auth_user_id] = lambda: "user-serpapi"
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    try:
        response = client.post(
            "/tenants",
            json={"lat": CHICAGO_LAT, "lng": CHICAGO_LNG},
            headers=_auth_headers("user-serpapi"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 422
    assert fake_repo.calls == []
    mock_fetch.assert_not_called()


@pytest.mark.integration
def test_fetch_place_details_live():
    if not os.getenv("GOOGLE_PLACES_API_KEY"):
        pytest.skip("GOOGLE_PLACES_API_KEY required for live Place Details test")

    from app.db.places_client import fetch_place_details

    details = fetch_place_details(CHICAGO_PLACE_ID)
    assert details.name
    assert details.formatted_address
    assert isinstance(details.lat, float)
    assert isinstance(details.lng, float)
