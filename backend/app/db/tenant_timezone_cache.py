"""In-memory cache for tenant IANA timezone strings."""

from __future__ import annotations

import logging

from app.db.booking_repository import BookingRepository

logger = logging.getLogger(__name__)

# There is currently no tenant timezone update API path; this cache is only
# cleared explicitly in tests (or on process restart).
_tenant_timezone_cache: dict[str, str | None] = {}


def clear_tenant_timezone_cache() -> None:
    """Clear the in-memory cache (intended for tests)."""
    _tenant_timezone_cache.clear()


def get_cached_tenant_timezone(
    tenant_id: str | None,
    repository: BookingRepository | None = None,
) -> str | None:
    """Return the tenant timezone, or None if ``tenant_id`` is missing or lookup fails."""
    if tenant_id is None or not tenant_id.strip():
        return None

    tid = tenant_id.strip()
    if tid in _tenant_timezone_cache:
        return _tenant_timezone_cache[tid]

    repo = repository or BookingRepository()
    try:
        timezone_name = repo.get_tenant_timezone(tid)
    except Exception as exc:
        logger.warning(
            "Failed to resolve tenant timezone for tenant_id=%s: %s",
            tid,
            exc,
        )
        timezone_name = None

    _tenant_timezone_cache[tid] = timezone_name
    return timezone_name
