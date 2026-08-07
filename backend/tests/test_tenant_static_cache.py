"""Unit tests for process-memory tenant static caches and invalidation."""

from __future__ import annotations

from unittest.mock import MagicMock

from app.db.booking_repository import BookingRepository, ServiceRecord
from app.db.tenant_repository import TenantRepository
from app.db.tenant_static_cache import (
    clear_tenant_static_caches,
    get_cached_business_hours,
    get_cached_onboarding_complete,
    get_cached_tenant_id_for_phone,
    get_cached_tenant_services,
    invalidate_onboarding_complete_cache,
    invalidate_tenant_catalog_cache,
    invalidate_tenant_phone_cache,
    invalidate_tenant_phone_cache_for_tenant,
)


def setup_function() -> None:
    clear_tenant_static_caches()


def teardown_function() -> None:
    clear_tenant_static_caches()


def test_phone_cache_hit_skips_loader() -> None:
    calls = {"n": 0}

    def loader() -> str | None:
        calls["n"] += 1
        return "tenant-1"

    assert get_cached_tenant_id_for_phone("+15550001111", loader) == "tenant-1"
    assert get_cached_tenant_id_for_phone("+15550001111", loader) == "tenant-1"
    assert calls["n"] == 1


def test_phone_cache_invalidation_reloads() -> None:
    values = iter(["tenant-old", "tenant-new"])

    def loader() -> str | None:
        return next(values)

    phone = "+15550002222"
    assert get_cached_tenant_id_for_phone(phone, loader) == "tenant-old"
    invalidate_tenant_phone_cache(phone)
    assert get_cached_tenant_id_for_phone(phone, loader) == "tenant-new"


def test_phone_cache_invalidation_by_tenant_id() -> None:
    get_cached_tenant_id_for_phone("+1aaa", lambda: "tenant-1")
    get_cached_tenant_id_for_phone("+1bbb", lambda: "tenant-2")
    invalidate_tenant_phone_cache_for_tenant("tenant-1")

    calls = {"n": 0}

    def reload_a() -> str | None:
        calls["n"] += 1
        return "tenant-1"

    assert get_cached_tenant_id_for_phone("+1aaa", reload_a) == "tenant-1"
    assert calls["n"] == 1
    assert get_cached_tenant_id_for_phone("+1bbb", lambda: "should-not-run") == "tenant-2"


def test_onboarding_cache_invalidation() -> None:
    values = iter([False, True])

    def loader() -> bool:
        return next(values)

    assert get_cached_onboarding_complete("t1", loader) is False
    assert get_cached_onboarding_complete("t1", loader) is False
    invalidate_onboarding_complete_cache("t1")
    assert get_cached_onboarding_complete("t1", loader) is True


def test_catalog_cache_invalidation_reloads_services_and_hours() -> None:
    service_loads = {"n": 0}
    hours_loads = {"n": 0}

    def load_services() -> list[ServiceRecord]:
        service_loads["n"] += 1
        if service_loads["n"] == 1:
            return [ServiceRecord(id="s1", name="Old Cut", duration_minutes=60)]
        return [ServiceRecord(id="s1", name="New Cut", duration_minutes=60)]

    def load_hours() -> dict | None:
        hours_loads["n"] += 1
        if hours_loads["n"] == 1:
            return {"mon": ["09:00", "17:00"]}
        return {"mon": ["10:00", "18:00"]}

    assert get_cached_tenant_services("t1", load_services)[0].name == "Old Cut"
    assert get_cached_business_hours("t1", load_hours) == {"mon": ["09:00", "17:00"]}
    assert service_loads["n"] == 1
    assert hours_loads["n"] == 1

    invalidate_tenant_catalog_cache("t1")

    assert get_cached_tenant_services("t1", load_services)[0].name == "New Cut"
    assert get_cached_business_hours("t1", load_hours) == {"mon": ["10:00", "18:00"]}
    assert service_loads["n"] == 2
    assert hours_loads["n"] == 2


def test_tenant_repository_phone_update_invalidates_cache() -> None:
    client = MagicMock()
    select_result = MagicMock()
    select_result.data = [{"id": "tenant-1"}]
    (
        client.table.return_value.select.return_value.eq.return_value.limit.return_value.execute
    ).return_value = select_result
    update_result = MagicMock()
    update_result.data = [{"id": "tenant-1"}]
    (
        client.table.return_value.update.return_value.eq.return_value.execute
    ).return_value = update_result

    repo = TenantRepository(client)
    assert repo.find_tenant_by_phone_number("+15551112222") == "tenant-1"
    assert client.table.call_count == 1

    # Cache hit — no extra table call for lookup
    assert repo.find_tenant_by_phone_number("+15551112222") == "tenant-1"
    assert client.table.call_count == 1

    repo.update_twilio_phone_number("tenant-1", "+15551112222")

    select_result.data = [{"id": "tenant-1"}]
    assert repo.find_tenant_by_phone_number("+15551112222") == "tenant-1"
    # After invalidation, lookup hits the DB again
    assert client.table.call_count >= 3


def test_booking_repository_service_cache_invalidation() -> None:
    client = MagicMock()
    first = MagicMock()
    first.data = [
        {
            "id": "svc-1",
            "name": "Haircut",
            "duration_minutes": 60,
            "price": None,
            "price_min": 30.0,
            "price_max": 40.0,
            "price_unit": "from",
            "requires_consultation": False,
        },
    ]
    second = MagicMock()
    second.data = [
        {
            "id": "svc-1",
            "name": "Deluxe Cut",
            "duration_minutes": 60,
            "price": None,
            "price_min": 50.0,
            "price_max": 60.0,
            "price_unit": "from",
            "requires_consultation": False,
        },
    ]
    execute = (
        client.table.return_value.select.return_value.eq.return_value.eq.return_value.execute
    )
    execute.side_effect = [first, second]

    repo = BookingRepository(client)
    assert repo.find_service_by_name("tenant-1", "Haircut") is not None
    assert repo.find_service_by_name("tenant-1", "Haircut") is not None
    assert execute.call_count == 1

    invalidate_tenant_catalog_cache("tenant-1")
    found = repo.find_service_by_name("tenant-1", "Deluxe Cut")
    assert found is not None
    assert found.name == "Deluxe Cut"
    assert execute.call_count == 2


def test_booking_repository_business_hours_cache_invalidation() -> None:
    client = MagicMock()
    first = MagicMock()
    first.data = {"business_hours": {"mon": ["09:00", "17:00"]}}
    second = MagicMock()
    second.data = {"business_hours": {"mon": ["10:00", "18:00"]}}
    execute = (
        client.table.return_value.select.return_value.eq.return_value.maybe_single.return_value.execute
    )
    execute.side_effect = [first, second]

    repo = BookingRepository(client)
    assert repo.get_tenant_business_hours("tenant-1") == {"mon": ["09:00", "17:00"]}
    assert repo.get_tenant_business_hours("tenant-1") == {"mon": ["09:00", "17:00"]}
    assert execute.call_count == 1

    invalidate_tenant_catalog_cache("tenant-1")
    assert repo.get_tenant_business_hours("tenant-1") == {"mon": ["10:00", "18:00"]}
    assert execute.call_count == 2
