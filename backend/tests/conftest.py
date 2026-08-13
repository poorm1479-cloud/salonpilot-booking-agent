"""Shared pytest fixtures for Supabase-backed integration tests."""

from __future__ import annotations

import os
import uuid
from collections.abc import Generator
from datetime import date, timedelta

import pytest
from dotenv import load_dotenv
from postgrest.exceptions import APIError
from supabase import Client

from tests.auth_helpers import install_jwks_mock

load_dotenv()


@pytest.fixture(autouse=True)
def _mock_supabase_jwks(monkeypatch: pytest.MonkeyPatch) -> None:
    install_jwks_mock(monkeypatch)

_has_supabase_env = bool(
    os.getenv("SUPABASE_URL") and os.getenv("SUPABASE_SERVICE_ROLE_KEY")
)

integration = pytest.mark.skipif(
    not _has_supabase_env,
    reason="SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY required for integration tests",
)


@pytest.fixture(autouse=True)
def _memory_session_store_for_unit_tests(monkeypatch: pytest.MonkeyPatch) -> Generator[None, None, None]:
    """Keep TestClient and unit tests on in-memory sessions unless a test opts out."""
    monkeypatch.setenv("SESSION_STORE_BACKEND", "memory")
    from app import dependencies
    from app.db.tenant_static_cache import clear_tenant_static_caches
    from app.db.tenant_timezone_cache import clear_tenant_timezone_cache

    clear_tenant_timezone_cache()
    clear_tenant_static_caches()
    dependencies.get_session_manager.cache_clear()
    dependencies.get_conversation_orchestrator.cache_clear()
    dependencies.get_tenant_repository.cache_clear()
    dependencies.get_twilio_number_service.cache_clear()
    yield
    clear_tenant_timezone_cache()
    clear_tenant_static_caches()
    dependencies.get_session_manager.cache_clear()
    dependencies.get_conversation_orchestrator.cache_clear()
    dependencies.get_tenant_repository.cache_clear()
    dependencies.get_twilio_number_service.cache_clear()


@pytest.fixture(scope="session")
def supabase_client() -> Client:
    if not _has_supabase_env:
        pytest.skip("Supabase env not configured")
    from app.db.supabase_client import create_supabase_client

    return create_supabase_client()


@pytest.fixture
def booking_tenant(supabase_client: Client) -> Generator[dict[str, str], None, None]:
    suffix = uuid.uuid4().hex[:12]
    try:
        tenant_resp = (
            supabase_client.table("tenants")
            .insert(
                {
                    "name": f"pytest-tenant-{suffix}",
                    "timezone": "America/Los_Angeles",
                    "public_slug": f"t{suffix}",
                }
            )
            .execute()
        )
    except APIError as exc:
        if exc.code == "42501":
            pytest.skip(
                "Supabase RLS blocked tenant insert; use SUPABASE_SERVICE_ROLE_KEY "
                "(not the publishable/anon key) or run tests against local Supabase."
            )
        raise

    tenant_id = str(tenant_resp.data[0]["id"])

    staff_resp = (
        supabase_client.table("staff")
        .insert(
            {
                "tenant_id": tenant_id,
                "name": "Test Stylist",
                "is_active": True,
            }
        )
        .execute()
    )
    staff_id = str(staff_resp.data[0]["id"])

    service_name = f"Haircut-{suffix}"
    service_resp = (
        supabase_client.table("services")
        .insert(
            {
                "tenant_id": tenant_id,
                "name": service_name,
                "duration_minutes": 60,
                "is_active": True,
            }
        )
        .execute()
    )
    service_id = str(service_resp.data[0]["id"])

    bundle = {
        "tenant_id": tenant_id,
        "staff_id": staff_id,
        "service_id": service_id,
        "service_name": service_name,
        "future_date": (date.today() + timedelta(days=14)).isoformat(),
    }

    try:
        yield bundle
    finally:
        supabase_client.table("bookings").delete().eq("tenant_id", tenant_id).execute()
        supabase_client.table("customers").delete().eq("tenant_id", tenant_id).execute()
        supabase_client.table("services").delete().eq("tenant_id", tenant_id).execute()
        supabase_client.table("staff").delete().eq("tenant_id", tenant_id).execute()
        supabase_client.table("tenants").delete().eq("id", tenant_id).execute()


@pytest.fixture
def repository(supabase_client: Client) -> BookingRepository:
    from app.db.booking_repository import BookingRepository

    return BookingRepository(supabase_client)
