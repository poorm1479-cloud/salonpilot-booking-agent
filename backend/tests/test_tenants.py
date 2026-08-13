"""Tests for POST /tenants (Places-backed salon signup)."""

from __future__ import annotations

import os
import threading
import uuid
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from postgrest.exceptions import APIError

from app.api.tenants import provision_tenant_phone_number
from app.auth.dependencies import get_current_auth_user_id
from app.db.places_client import PlaceDetails, PlaceLookupError
from app.db.tenant_repository import (
    CreatedTenant,
    TenantCreationError,
    TenantProvisioningState,
    TenantRepository,
)
from app.db.timezone_resolver import TimezoneResolutionError
from app.db.twilio_number_service import PhoneNumberProvisioningError, ProvisionedPhoneNumber
from app.dependencies import get_tenant_repository, get_twilio_number_service
from app.main import app
from tests.auth_helpers import make_es256_access_token
from tests.conftest import integration

client = TestClient(app)

CHICAGO_LAT = 41.8781
CHICAGO_LNG = -87.6298
CHICAGO_PLACE_ID = "ChIJ7cv00DwsDogRAMDACa2m4K8"


class _FakeTwilioNumberService:
    def __init__(
        self,
        phone: str = "+13125550999",
        *,
        was_test_reuse: bool = False,
    ) -> None:
        self.phone = phone
        self.was_test_reuse = was_test_reuse
        self.calls: list[dict] = []
        self.released: list[str] = []
        self.error: Exception | None = None
        self.release_error: Exception | None = None

    def search_and_purchase_number(self, **kwargs) -> ProvisionedPhoneNumber:
        self.calls.append(kwargs)
        if self.error is not None:
            raise self.error
        return ProvisionedPhoneNumber(
            phone_number=self.phone,
            was_test_reuse=self.was_test_reuse,
        )

    def release_number(self, phone_number: str) -> None:
        self.released.append(phone_number)
        if self.release_error is not None:
            raise self.release_error


class _FakeTenantRepository:
    def __init__(self) -> None:
        self.calls: list[dict[str, str]] = []
        self.members: set[tuple[str, str]] = {("user-abc", "tenant-test-1")}
        self.provisioning: dict[str, TenantProvisioningState] = {}
        self.public_slugs: dict[str, str] = {}
        self.updated_phones: list[tuple[str, str]] = []
        self.released_phones: list[tuple[str, str]] = []
        self.phone_ops: list[tuple] = []

    def create_salon_tenant(self, **kwargs: str) -> object:
        self.calls.append(kwargs)
        created = CreatedTenant(
            tenant_id="tenant-test-1",
            staff_id="staff-test-1",
            name=kwargs["name"],
            address=kwargs["address"],
            timezone=kwargs["timezone"],
        )
        self.provisioning[created.tenant_id] = TenantProvisioningState(
            tenant_id=created.tenant_id,
            name=created.name,
            address=created.address,
            timezone=created.timezone,
            twilio_phone_number=None,
            transfer_phone_number=None,
            google_place_id=kwargs.get("google_place_id"),
        )
        return created

    def is_tenant_member(self, auth_user_id: str, tenant_id: str) -> bool:
        return (auth_user_id, tenant_id) in self.members

    def get_tenant_provisioning_state(
        self, tenant_id: str
    ) -> TenantProvisioningState | None:
        return self.provisioning.get(tenant_id)

    def get_tenant_book_link(self, tenant_id: str) -> tuple[str, str, str] | None:
        state = self.provisioning.get(tenant_id)
        if state is None:
            return None
        slug = self.public_slugs.get(tenant_id)
        if not slug:
            return None
        return (tenant_id, state.name, slug)

    def release_twilio_phone_number(
        self, phone_number: str, except_tenant_id: str
    ) -> None:
        self.released_phones.append((phone_number, except_tenant_id))
        self.phone_ops.append(("release", phone_number, except_tenant_id))

    def update_twilio_phone_number(self, tenant_id: str, phone_number: str) -> None:
        self.updated_phones.append((tenant_id, phone_number))
        self.phone_ops.append(("update", tenant_id, phone_number))
        state = self.provisioning.get(tenant_id)
        if state is None:
            return
        self.provisioning[tenant_id] = TenantProvisioningState(
            tenant_id=state.tenant_id,
            name=state.name,
            address=state.address,
            timezone=state.timezone,
            twilio_phone_number=phone_number,
            transfer_phone_number=state.transfer_phone_number,
            google_place_id=state.google_place_id,
        )

    def update_twilio_phone_number_if_unset(
        self, tenant_id: str, phone_number: str
    ) -> bool:
        state = self.provisioning.get(tenant_id)
        if state is None or state.twilio_phone_number is not None:
            return False
        self.update_twilio_phone_number(tenant_id, phone_number)
        return True


def _override_deps(
    fake_repo: _FakeTenantRepository,
    fake_twilio: _FakeTwilioNumberService | None = None,
    user_id: str = "user-abc",
) -> _FakeTwilioNumberService:
    twilio = fake_twilio or _FakeTwilioNumberService()
    app.dependency_overrides[get_current_auth_user_id] = lambda: user_id
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    app.dependency_overrides[get_twilio_number_service] = lambda: twilio
    return twilio


def _auth_headers(user_id: str | None = None) -> dict[str, str]:
    sub = user_id or str(uuid.uuid4())
    token = make_es256_access_token(sub=sub)
    return {"Authorization": f"Bearer {token}"}


def _mock_place() -> PlaceDetails:
    return PlaceDetails(
        place_id=CHICAGO_PLACE_ID,
        name="Mock Salon Chicago",
        formatted_address="123 Main St, Chicago, IL 60601",
        lat=CHICAGO_LAT,
        lng=CHICAGO_LNG,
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
    fake_twilio = _override_deps(fake_repo)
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
    assert body["address"] == "123 Main St, Chicago, IL 60601"
    assert body["timezone"] == "America/Chicago"
    assert len(fake_repo.calls) == 1
    assert fake_repo.updated_phones == [("tenant-test-1", "+13125550999")]
    assert fake_repo.released_phones == []
    assert fake_twilio.calls[0]["lat"] == CHICAGO_LAT
    assert fake_twilio.calls[0]["lng"] == CHICAGO_LNG
    assert fake_twilio.calls[0]["zip_code"] == "60601"
    mock_fetch.assert_called_once_with(CHICAGO_PLACE_ID)


@patch(
    "app.api.tenants.fetch_place_details",
    side_effect=PlaceLookupError("invalid place_id"),
)
def test_create_tenant_invalid_place_id_returns_422(mock_fetch):
    fake_repo = _FakeTenantRepository()
    _override_deps(fake_repo)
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
    _override_deps(fake_repo)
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
    app.dependency_overrides[get_twilio_number_service] = lambda: _FakeTwilioNumberService()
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
@patch("app.api.tenants._run_provision_tenant_phone_number_safe")
def test_create_tenant_integration_default_staff(
    mock_provision,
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
    app.dependency_overrides[get_twilio_number_service] = lambda: _FakeTwilioNumberService()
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
    fake_twilio = _override_deps(fake_repo, user_id="user-manual")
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
    assert "60601" in fake_repo.calls[0]["address"]
    assert fake_repo.calls[0]["address"] == "456 Oak St, Chicago, IL, 60601"
    assert fake_twilio.calls[0]["zip_code"] == "60601"
    assert fake_twilio.calls[0]["lat"] is None
    mock_zip_tz.assert_called_once_with("60601")


@patch("app.api.tenants.resolve_timezone_from_zip", return_value="America/Chicago")
def test_create_tenant_manual_address_includes_zip_for_persistence(mock_zip_tz):
    """Manual signup persists address with zip so retry provisioning can extract it."""
    fake_repo = _FakeTenantRepository()
    _override_deps(fake_repo, user_id="user-manual")
    try:
        response = client.post(
            "/tenants",
            json={
                "salon_name": "Bare Zip Salon",
                "address": "123 Main St, City",
                "zip_code": "90210",
            },
            headers=_auth_headers("user-manual"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert fake_repo.calls[0]["address"] == "123 Main St, City, 90210"
    assert "90210" in response.json()["address"]


@patch("app.api.tenants.resolve_timezone_from_zip", return_value="America/Chicago")
def test_create_tenant_manual_does_not_duplicate_zip_already_in_address(mock_zip_tz):
    fake_repo = _FakeTenantRepository()
    _override_deps(fake_repo, user_id="user-manual")
    try:
        response = client.post(
            "/tenants",
            json={
                "salon_name": "Already Has Zip",
                "address": "123 Main St, City, 90210",
                "zip_code": "90210",
            },
            headers=_auth_headers("user-manual"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert fake_repo.calls[0]["address"] == "123 Main St, City, 90210"


def test_provision_phone_number_extracts_zip_without_state_abbreviation():
    """Retry endpoint must pull zip from manual addresses that omit state codes."""
    fake_repo = _FakeTenantRepository()
    fake_repo.members.add(("user-abc", "tenant-retry-manual"))
    fake_repo.provisioning["tenant-retry-manual"] = TenantProvisioningState(
        tenant_id="tenant-retry-manual",
        name="Manual Retry Salon",
        address="123 Main St, City, 12345",
        timezone="America/Chicago",
        twilio_phone_number=None,
        transfer_phone_number=None,
        google_place_id=None,
    )
    fake_twilio = _override_deps(fake_repo)
    try:
        response = client.post(
            "/tenants/tenant-retry-manual/provision-phone-number",
            headers=_auth_headers("user-abc"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert fake_twilio.calls[0]["zip_code"] == "12345"


def test_extract_zip_from_address_matches_standalone_tokens():
    from app.api.tenants import _extract_zip_from_address

    assert _extract_zip_from_address("123 Main St, City, ST 12345, USA") == "12345"
    assert _extract_zip_from_address("123 Main St, City, 12345") == "12345"
    assert _extract_zip_from_address("456 Oak St, Chicago, IL 60601-1234") == "60601"
    assert _extract_zip_from_address("no zip here") is None


@patch(
    "app.api.tenants.resolve_timezone_from_zip",
    side_effect=TimezoneResolutionError("No location found for postal code '00000' in US"),
)
def test_create_tenant_manual_invalid_zip_returns_422(mock_zip_tz):
    fake_repo = _FakeTenantRepository()
    _override_deps(fake_repo, user_id="user-manual")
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
    _override_deps(fake_repo, user_id="user-manual")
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
    _override_deps(fake_repo, user_id="user-manual")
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
    _override_deps(fake_repo, user_id="user-manual")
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
    fake_twilio = _override_deps(fake_repo, user_id="user-serpapi")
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
    assert fake_twilio.calls[0]["lat"] == CHICAGO_LAT
    assert fake_twilio.calls[0]["lng"] == CHICAGO_LNG
    mock_fetch.assert_not_called()


@patch("app.api.tenants.fetch_place_details")
def test_create_tenant_lat_lng_requires_name_and_address(mock_fetch):
    fake_repo = _FakeTenantRepository()
    _override_deps(fake_repo, user_id="user-serpapi")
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


def test_provision_phone_number_success():
    fake_repo = _FakeTenantRepository()
    fake_repo.members.add(("user-abc", "tenant-retry-1"))
    fake_repo.provisioning["tenant-retry-1"] = TenantProvisioningState(
        tenant_id="tenant-retry-1",
        name="Retry Salon",
        address="123 Main St, Chicago, IL 60601",
        timezone="America/Chicago",
        twilio_phone_number=None,
        transfer_phone_number=None,
        google_place_id=None,
    )
    fake_twilio = _override_deps(fake_repo)
    try:
        response = client.post(
            "/tenants/tenant-retry-1/provision-phone-number",
            headers=_auth_headers("user-abc"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    body = response.json()
    assert body["twilio_phone_number"] == "+13125550999"
    assert body["tenant_id"] == "tenant-retry-1"
    assert fake_twilio.calls[0]["zip_code"] == "60601"
    assert fake_repo.updated_phones == [("tenant-retry-1", "+13125550999")]
    assert fake_repo.released_phones == []


def test_provision_phone_number_test_reuse_releases_before_update():
    fake_repo = _FakeTenantRepository()
    fake_repo.members.add(("user-abc", "tenant-retry-1"))
    fake_repo.provisioning["tenant-retry-1"] = TenantProvisioningState(
        tenant_id="tenant-retry-1",
        name="Retry Salon",
        address="123 Main St, Chicago, IL 60601",
        timezone="America/Chicago",
        twilio_phone_number=None,
        transfer_phone_number=None,
        google_place_id=None,
    )
    fake_twilio = _FakeTwilioNumberService(
        phone="+15551234567",
        was_test_reuse=True,
    )
    _override_deps(fake_repo, fake_twilio=fake_twilio)
    try:
        response = client.post(
            "/tenants/tenant-retry-1/provision-phone-number",
            headers=_auth_headers("user-abc"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert response.json()["twilio_phone_number"] == "+15551234567"
    assert fake_repo.phone_ops == [
        ("release", "+15551234567", "tenant-retry-1"),
        ("update", "tenant-retry-1", "+15551234567"),
    ]
    assert fake_repo.released_phones == [("+15551234567", "tenant-retry-1")]
    assert fake_repo.updated_phones == [("tenant-retry-1", "+15551234567")]


def test_get_tenant_returns_null_phone_before_provisioning():
    fake_repo = _FakeTenantRepository()
    fake_repo.members.add(("user-abc", "tenant-get-1"))
    fake_repo.provisioning["tenant-get-1"] = TenantProvisioningState(
        tenant_id="tenant-get-1",
        name="Poll Salon",
        address="123 Main",
        timezone="America/Chicago",
        twilio_phone_number=None,
        transfer_phone_number=None,
        google_place_id=None,
    )
    _override_deps(fake_repo)
    try:
        response = client.get(
            "/tenants/tenant-get-1",
            headers=_auth_headers("user-abc"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    body = response.json()
    assert body == {
        "tenant_id": "tenant-get-1",
        "name": "Poll Salon",
        "twilio_phone_number": None,
        "public_slug": None,
    }


def test_get_tenant_returns_phone_after_provisioning():
    fake_repo = _FakeTenantRepository()
    fake_repo.members.add(("user-abc", "tenant-get-1"))
    fake_repo.provisioning["tenant-get-1"] = TenantProvisioningState(
        tenant_id="tenant-get-1",
        name="Poll Salon",
        address="123 Main",
        timezone="America/Chicago",
        twilio_phone_number="+13125550999",
        transfer_phone_number=None,
        google_place_id=None,
    )
    _override_deps(fake_repo)
    try:
        response = client.get(
            "/tenants/tenant-get-1",
            headers=_auth_headers("user-abc"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert response.json()["twilio_phone_number"] == "+13125550999"


def test_get_tenant_forbidden_for_non_member():
    fake_repo = _FakeTenantRepository()
    fake_repo.provisioning["tenant-get-1"] = TenantProvisioningState(
        tenant_id="tenant-get-1",
        name="Poll Salon",
        address="123 Main",
        timezone="America/Chicago",
        twilio_phone_number=None,
        transfer_phone_number=None,
        google_place_id=None,
    )
    _override_deps(fake_repo, user_id="outsider")
    try:
        response = client.get(
            "/tenants/tenant-get-1",
            headers=_auth_headers("outsider"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 403


def test_get_tenant_not_found():
    fake_repo = _FakeTenantRepository()
    fake_repo.members.add(("user-abc", "missing-tenant"))
    _override_deps(fake_repo)
    try:
        response = client.get(
            "/tenants/missing-tenant",
            headers=_auth_headers("user-abc"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 404


def test_provision_phone_number_conflict_when_already_set():
    fake_repo = _FakeTenantRepository()
    fake_repo.members.add(("user-abc", "tenant-retry-1"))
    fake_repo.provisioning["tenant-retry-1"] = TenantProvisioningState(
        tenant_id="tenant-retry-1",
        name="Retry Salon",
        address="123 Main",
        timezone="America/Chicago",
        twilio_phone_number="+13125550000",
        transfer_phone_number=None,
        google_place_id=None,
    )
    fake_twilio = _override_deps(fake_repo)
    try:
        response = client.post(
            "/tenants/tenant-retry-1/provision-phone-number",
            headers=_auth_headers("user-abc"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 409
    assert "already provisioned" in response.json()["detail"]
    assert fake_twilio.calls == []


def test_provision_phone_number_forbidden_for_non_member():
    fake_repo = _FakeTenantRepository()
    fake_repo.provisioning["tenant-retry-1"] = TenantProvisioningState(
        tenant_id="tenant-retry-1",
        name="Retry Salon",
        address="123 Main",
        timezone="America/Chicago",
        twilio_phone_number=None,
        transfer_phone_number=None,
        google_place_id=None,
    )
    _override_deps(fake_repo, user_id="outsider")
    try:
        response = client.post(
            "/tenants/tenant-retry-1/provision-phone-number",
            headers=_auth_headers("outsider"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 403


def test_provision_phone_number_twilio_failure_returns_502():
    fake_repo = _FakeTenantRepository()
    fake_repo.members.add(("user-abc", "tenant-retry-1"))
    fake_repo.provisioning["tenant-retry-1"] = TenantProvisioningState(
        tenant_id="tenant-retry-1",
        name="Retry Salon",
        address="123 Main St, Chicago, IL 60601",
        timezone="America/Chicago",
        twilio_phone_number=None,
        transfer_phone_number=None,
        google_place_id=None,
    )
    fake_twilio = _FakeTwilioNumberService()
    fake_twilio.error = PhoneNumberProvisioningError("no numbers")
    _override_deps(fake_repo, fake_twilio=fake_twilio)
    try:
        response = client.post(
            "/tenants/tenant-retry-1/provision-phone-number",
            headers=_auth_headers("user-abc"),
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 502
    assert "no numbers" in response.json()["detail"]
    assert fake_repo.updated_phones == []
    assert fake_repo.released_phones == []


def test_concurrent_provision_purchases_once():
    """In-process lock serializes concurrent provision attempts for one tenant."""
    fake_repo = _FakeTenantRepository()
    tenant_id = "tenant-race-1"
    fake_repo.provisioning[tenant_id] = TenantProvisioningState(
        tenant_id=tenant_id,
        name="Race Salon",
        address="123 Main St, Chicago, IL 60601",
        timezone="America/Chicago",
        twilio_phone_number=None,
        transfer_phone_number=None,
        google_place_id=None,
    )

    entered_purchase = threading.Event()
    allow_finish = threading.Event()
    call_count = 0
    call_lock = threading.Lock()

    class _GatedTwilio(_FakeTwilioNumberService):
        def search_and_purchase_number(self, **kwargs) -> ProvisionedPhoneNumber:
            nonlocal call_count
            with call_lock:
                call_count += 1
            self.calls.append(kwargs)
            entered_purchase.set()
            assert allow_finish.wait(timeout=2.0)
            return ProvisionedPhoneNumber(
                phone_number=self.phone,
                was_test_reuse=False,
            )

    fake_twilio = _GatedTwilio(phone="+13125550111")
    results: list[str | None] = [None, None]
    errors: list[BaseException | None] = [None, None]

    def _run(index: int) -> None:
        try:
            results[index] = provision_tenant_phone_number(
                tenant_id=tenant_id,
                name="Race Salon",
                lat=None,
                lng=None,
                zip_code="60601",
                tenant_repository=fake_repo,
                twilio_number_service=fake_twilio,
            )
        except BaseException as exc:  # pragma: no cover - unexpected
            errors[index] = exc

    first = threading.Thread(target=_run, args=(0,))
    first.start()
    assert entered_purchase.wait(timeout=2.0)

    second = threading.Thread(target=_run, args=(1,))
    second.start()
    # Second thread should be blocked on the lock until the first finishes.
    allow_finish.set()
    first.join(timeout=2.0)
    second.join(timeout=2.0)

    assert errors == [None, None]
    assert call_count == 1
    assert len(fake_twilio.calls) == 1
    assert set(results) == {None, "+13125550111"}
    assert fake_repo.provisioning[tenant_id].twilio_phone_number == "+13125550111"
    assert fake_twilio.released == []


def test_conditional_update_race_releases_losing_number():
    """DB backstop: when claim fails, release the orphaned purchased number."""
    fake_repo = _FakeTenantRepository()
    tenant_id = "tenant-race-2"
    fake_repo.provisioning[tenant_id] = TenantProvisioningState(
        tenant_id=tenant_id,
        name="Backstop Salon",
        address="123 Main",
        timezone="America/Chicago",
        twilio_phone_number=None,
        transfer_phone_number=None,
        google_place_id=None,
    )
    # Pretend a winner already claimed a different number in the DB.
    fake_repo.provisioning[tenant_id] = TenantProvisioningState(
        tenant_id=tenant_id,
        name="Backstop Salon",
        address="123 Main",
        timezone="America/Chicago",
        twilio_phone_number="+13125550000",
        transfer_phone_number=None,
        google_place_id=None,
    )

    # Bypass the early "already set" check so we exercise the post-purchase path.
    # Simulate: state looked unset, we purchased, then conditional update loses.
    class _RaceRepo(_FakeTenantRepository):
        def __init__(self) -> None:
            super().__init__()
            self.provisioning = fake_repo.provisioning
            self._read_count = 0

        def get_tenant_provisioning_state(
            self, tid: str
        ) -> TenantProvisioningState | None:
            self._read_count += 1
            state = self.provisioning.get(tid)
            # First read inside the lock pretends the number is still unset so
            # we proceed to purchase (simulating lock bypass / multi-instance).
            if self._read_count == 1 and state is not None:
                return TenantProvisioningState(
                    tenant_id=state.tenant_id,
                    name=state.name,
                    address=state.address,
                    timezone=state.timezone,
                    twilio_phone_number=None,
                    transfer_phone_number=state.transfer_phone_number,
                    google_place_id=state.google_place_id,
                )
            return state

        def update_twilio_phone_number_if_unset(
            self, tid: str, phone_number: str
        ) -> bool:
            # Always fail the claim (winner already wrote +13125550000).
            self.updated_phones.append((tid, phone_number))
            self.phone_ops.append(("update_if_unset_miss", tid, phone_number))
            return False

    race_repo = _RaceRepo()
    fake_twilio = _FakeTwilioNumberService(phone="+13125550999")

    result = provision_tenant_phone_number(
        tenant_id=tenant_id,
        name="Backstop Salon",
        lat=None,
        lng=None,
        zip_code=None,
        tenant_repository=race_repo,
        twilio_number_service=fake_twilio,
    )

    assert result == "+13125550000"
    assert len(fake_twilio.calls) == 1
    assert fake_twilio.released == ["+13125550999"]


def test_conditional_update_race_does_not_release_test_reuse():
    fake_repo = _FakeTenantRepository()
    tenant_id = "tenant-race-3"
    fake_repo.provisioning[tenant_id] = TenantProvisioningState(
        tenant_id=tenant_id,
        name="Reuse Salon",
        address="123 Main",
        timezone="America/Chicago",
        twilio_phone_number="+15550001111",
        transfer_phone_number=None,
        google_place_id=None,
    )

    class _RaceRepo(_FakeTenantRepository):
        def __init__(self) -> None:
            super().__init__()
            self.provisioning = fake_repo.provisioning
            self._read_count = 0

        def get_tenant_provisioning_state(
            self, tid: str
        ) -> TenantProvisioningState | None:
            self._read_count += 1
            state = self.provisioning.get(tid)
            if self._read_count == 1 and state is not None:
                return TenantProvisioningState(
                    tenant_id=state.tenant_id,
                    name=state.name,
                    address=state.address,
                    timezone=state.timezone,
                    twilio_phone_number=None,
                    transfer_phone_number=state.transfer_phone_number,
                    google_place_id=state.google_place_id,
                )
            return state

        def update_twilio_phone_number_if_unset(
            self, tid: str, phone_number: str
        ) -> bool:
            return False

        def release_twilio_phone_number(
            self, phone_number: str, except_tenant_id: str
        ) -> None:
            self.released_phones.append((phone_number, except_tenant_id))

    race_repo = _RaceRepo()
    fake_twilio = _FakeTwilioNumberService(
        phone="+15551234567",
        was_test_reuse=True,
    )

    result = provision_tenant_phone_number(
        tenant_id=tenant_id,
        name="Reuse Salon",
        lat=None,
        lng=None,
        zip_code=None,
        tenant_repository=race_repo,
        twilio_number_service=fake_twilio,
    )

    assert result == "+15550001111"
    assert fake_twilio.released == []


def test_update_twilio_phone_number_if_unset_returns_false_when_set():
    client = MagicMock()
    update_result = MagicMock()
    update_result.data = []
    (
        client.table.return_value.update.return_value.eq.return_value.is_.return_value.execute
    ).return_value = update_result

    repo = TenantRepository(client)
    asserted = repo.update_twilio_phone_number_if_unset("tenant-1", "+15551112222")
    assert asserted is False
    client.table.return_value.update.return_value.eq.assert_called_once_with(
        "id", "tenant-1"
    )
    client.table.return_value.update.return_value.eq.return_value.is_.assert_called_once_with(
        "twilio_phone_number", "null"
    )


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


def test_search_places_and_enrich_require_auth():
    """Costly search/enrich APIs must not be callable anonymously."""
    response = client.get("/tenants/search-places", params={"query": "salon"})
    assert response.status_code == 401

    response = client.post(
        "/tenants/enrich-onboarding",
        json={
            "serp_result": {
                "name": "Mock",
                "formatted_address": "1 Main",
                "lat": 1.0,
                "lng": 2.0,
            }
        },
    )
    assert response.status_code == 401


def test_invalid_bearer_on_search_places_returns_401():
    response = client.get(
        "/tenants/search-places",
        params={"query": "salon"},
        headers={"Authorization": "Bearer not-a-real-token"},
    )
    assert response.status_code == 401


def test_search_places_rate_limit_is_per_authenticated_user(monkeypatch):
    from app.api.rate_limit import IPRateLimiter, reset_serpapi_search_rate_limiter

    reset_serpapi_search_rate_limiter()
    tiny = IPRateLimiter(max_requests=1, window_seconds=60)
    monkeypatch.setattr("app.api.rate_limit._serpapi_user_limiter", tiny)

    with patch("app.api.tenants.search_places", return_value=[]):
        first = client.get(
            "/tenants/search-places",
            params={"query": "salon"},
            headers=_auth_headers("user-rate-1"),
        )
        second_same_user = client.get(
            "/tenants/search-places",
            params={"query": "salon"},
            headers=_auth_headers("user-rate-1"),
        )
        other_user = client.get(
            "/tenants/search-places",
            params={"query": "salon"},
            headers=_auth_headers("user-rate-2"),
        )

    assert first.status_code == 200
    assert second_same_user.status_code == 429
    assert other_user.status_code == 200


def test_get_client_ip_uses_xff_only_when_trusted(monkeypatch):
    from app.api.rate_limit import get_client_ip
    from starlette.requests import Request

    monkeypatch.setenv("TRUSTED_PROXY_COUNT", "0")
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "GET",
        "scheme": "http",
        "path": "/",
        "raw_path": b"/",
        "query_string": b"",
        "headers": [(b"x-forwarded-for", b"203.0.113.9, 10.0.0.1")],
        "client": ("192.0.2.1", 12345),
        "server": ("test", 80),
    }
    request = Request(scope)
    assert get_client_ip(request) == "192.0.2.1"

    # N=1 → rightmost entry (address observed by the nearest trusted proxy).
    monkeypatch.setenv("TRUSTED_PROXY_COUNT", "1")
    assert get_client_ip(request) == "10.0.0.1"

    # N=2 → second from the right.
    monkeypatch.setenv("TRUSTED_PROXY_COUNT", "2")
    assert get_client_ip(request) == "203.0.113.9"
