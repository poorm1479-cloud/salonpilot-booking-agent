"""Process-memory caches for rarely-changing tenant reference data.

Invalidation on write paths is the primary freshness mechanism; TTL is a
safety net if a write path forgets to invalidate.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import TypeVar

from app.db.booking_repository import ServiceRecord, StaffRecord

# TODO: Replace with Redis or DB when running multiple server instances;
# these in-memory stores do not survive restarts or share state across workers.

_DEFAULT_TTL_SECONDS = 20 * 60

T = TypeVar("T")


@dataclass
class _CacheEntry:
    value: object
    expires_at: float


_phone_to_tenant: dict[str, _CacheEntry] = {}
_onboarding_complete: dict[str, _CacheEntry] = {}
_tenant_services: dict[str, _CacheEntry] = {}
_default_staff: dict[str, _CacheEntry] = {}
_business_hours: dict[str, _CacheEntry] = {}


def clear_tenant_static_caches() -> None:
    """Clear all static tenant caches (intended for tests)."""
    _phone_to_tenant.clear()
    _onboarding_complete.clear()
    _tenant_services.clear()
    _default_staff.clear()
    _business_hours.clear()


def _purge_expired(store: dict[str, _CacheEntry]) -> None:
    now = time.monotonic()
    expired = [key for key, entry in store.items() if entry.expires_at <= now]
    for key in expired:
        del store[key]


def _get_or_load(
    store: dict[str, _CacheEntry],
    key: str,
    loader: Callable[[], T],
    *,
    ttl_seconds: float = _DEFAULT_TTL_SECONDS,
) -> T:
    _purge_expired(store)
    entry = store.get(key)
    if entry is not None:
        return entry.value  # type: ignore[return-value]
    value = loader()
    store[key] = _CacheEntry(
        value=value,
        expires_at=time.monotonic() + ttl_seconds,
    )
    return value


def get_cached_tenant_id_for_phone(
    twilio_number: str,
    loader: Callable[[], str | None],
) -> str | None:
    return _get_or_load(_phone_to_tenant, twilio_number, loader)


def invalidate_tenant_phone_cache(twilio_number: str | None = None) -> None:
    if twilio_number is None:
        _phone_to_tenant.clear()
        return
    _phone_to_tenant.pop(twilio_number, None)


def invalidate_tenant_phone_cache_for_tenant(tenant_id: str) -> None:
    """Drop any phone→tenant entries that currently map to ``tenant_id``."""
    stale = [
        phone
        for phone, entry in _phone_to_tenant.items()
        if entry.value == tenant_id
    ]
    for phone in stale:
        del _phone_to_tenant[phone]


def get_cached_onboarding_complete(
    tenant_id: str,
    loader: Callable[[], bool],
) -> bool:
    return _get_or_load(_onboarding_complete, tenant_id, loader)


def invalidate_onboarding_complete_cache(tenant_id: str) -> None:
    _onboarding_complete.pop(tenant_id, None)


def get_cached_tenant_services(
    tenant_id: str,
    loader: Callable[[], list[ServiceRecord]],
) -> list[ServiceRecord]:
    return _get_or_load(_tenant_services, tenant_id, loader)


def get_cached_default_staff(
    tenant_id: str,
    loader: Callable[[], StaffRecord | None],
) -> StaffRecord | None:
    return _get_or_load(_default_staff, tenant_id, loader)


def get_cached_business_hours(
    tenant_id: str,
    loader: Callable[[], dict | None],
) -> dict | None:
    return _get_or_load(_business_hours, tenant_id, loader)


def invalidate_tenant_catalog_cache(tenant_id: str) -> None:
    """Invalidate services, default staff, and business hours for a tenant."""
    _tenant_services.pop(tenant_id, None)
    _default_staff.pop(tenant_id, None)
    _business_hours.pop(tenant_id, None)
