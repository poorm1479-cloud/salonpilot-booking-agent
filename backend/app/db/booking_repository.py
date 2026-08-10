import logging
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from postgrest.exceptions import APIError
from supabase import Client

from app.db.booking_time import _timezone, local_day_bounds_utc
from app.db.supabase_client import get_supabase_client

logger = logging.getLogger(__name__)
SLOT_GRANULARITY_MINUTES = 30
_ACTIVE_BOOKING_STATUSES = ("held", "confirmed")


class SlotConflictError(Exception):
    """Raised when insert violates no_overlapping_bookings."""


class BookingNotFoundError(Exception):
    """Raised when a booking row is missing for the given tenant."""


# TODO: services.price column is now unused; drop in a future migration once confirmed safe


@dataclass(frozen=True)
class ServiceRecord:
    id: str
    name: str
    duration_minutes: int
    # deprecated — use price_min/price_max instead
    price: float | None = None
    price_min: float | None = None
    price_max: float | None = None
    price_unit: str | None = None
    category: str = "General"
    requires_consultation: bool = False


@dataclass(frozen=True)
class StaffRecord:
    id: str
    name: str


@dataclass(frozen=True)
class CustomerRecord:
    id: str
    phone: str
    name: str | None


@dataclass(frozen=True)
class BookingRecord:
    id: str
    service_id: str
    staff_id: str
    customer_id: str | None
    start_time: datetime
    end_time: datetime
    status: str


@dataclass(frozen=True)
class SlotCandidate:
    date: str
    time: str
    staff: str


class BookingRepository:
    def __init__(self, client: Client | None = None) -> None:
        self._client_override = client

    @property
    def _client(self) -> Client:
        if self._client_override is not None:
            return self._client_override
        return get_supabase_client()

    def get_tenant_timezone(self, tenant_id: str) -> str:
        response = (
            self._client.table("tenants")
            .select("timezone")
            .eq("id", tenant_id)
            .maybe_single()
            .execute()
        )
        row = _maybe_single_data(response)
        if not row:
            raise ValueError(f"Tenant not found: {tenant_id}")
        return str(row["timezone"])

    def get_tenant_business_hours(self, tenant_id: str) -> dict | None:
        """Return tenants.business_hours JSONB, or None if unset / tenant missing."""
        from app.db.tenant_static_cache import get_cached_business_hours

        def _load() -> dict | None:
            response = (
                self._client.table("tenants")
                .select("business_hours")
                .eq("id", tenant_id)
                .maybe_single()
                .execute()
            )
            row = _maybe_single_data(response)
            if not row:
                return None
            hours = row.get("business_hours")
            if hours is None or hours == {}:
                return None
            if not isinstance(hours, dict):
                return None
            return hours

        return get_cached_business_hours(tenant_id, _load)

    def find_service_by_name(self, tenant_id: str, name: str) -> ServiceRecord | None:
        trimmed = name.strip()
        if not trimmed:
            return None
        from app.db.tenant_static_cache import get_cached_tenant_services

        services = get_cached_tenant_services(
            tenant_id,
            lambda: self._load_active_services(tenant_id),
        )
        needle = trimmed.casefold()
        for service in services:
            if service.name.casefold() == needle:
                return service
        return None

    def find_services_by_partial_name(
        self,
        tenant_id: str,
        name: str,
    ) -> list[ServiceRecord]:
        """Return active services whose names contain ``name`` (case-insensitive).

        Exact matches are not special-cased here; callers that want an exact
        fast path should use ``find_service_by_name`` first. Results are sorted
        by service name.
        """
        trimmed = name.strip()
        if not trimmed:
            return []
        from app.db.tenant_static_cache import get_cached_tenant_services

        services = get_cached_tenant_services(
            tenant_id,
            lambda: self._load_active_services(tenant_id),
        )
        needle = trimmed.casefold()
        matches = [
            service for service in services if needle in service.name.casefold()
        ]
        return sorted(matches, key=lambda service: service.name.casefold())

    def _load_active_services(self, tenant_id: str) -> list[ServiceRecord]:
        response = (
            self._client.table("services")
            .select(
                "id, name, duration_minutes, price, price_min, price_max, "
                "price_unit, category, requires_consultation"
            )
            .eq("tenant_id", tenant_id)
            .eq("is_active", True)
            .execute()
        )
        rows = response.data or []
        return [_service_from_row(row) for row in rows]

    def list_active_services(self, tenant_id: str) -> list[ServiceRecord]:
        return self._load_active_services(tenant_id)

    def get_default_staff(self, tenant_id: str) -> StaffRecord | None:
        # TODO: once multi-stylist tenants are supported, resolve via booking.staff text match
        # or customers.primary_staff_id instead of assuming a single row.
        from app.db.tenant_static_cache import get_cached_default_staff

        def _load() -> StaffRecord | None:
            response = (
                self._client.table("staff")
                .select("id, name")
                .eq("tenant_id", tenant_id)
                .eq("is_active", True)
                .limit(1)
                .execute()
            )
            rows = response.data or []
            if not rows:
                return None
            row = rows[0]
            return StaffRecord(id=str(row["id"]), name=str(row["name"]))

        return get_cached_default_staff(tenant_id, _load)

    def find_customer(self, tenant_id: str, phone: str) -> CustomerRecord | None:
        trimmed = phone.strip()
        if not trimmed:
            return None
        response = (
            self._client.table("customers")
            .select("id, phone, name")
            .eq("tenant_id", tenant_id)
            .eq("phone", trimmed)
            .maybe_single()
            .execute()
        )
        row = _maybe_single_data(response)
        if not row:
            return None
        return CustomerRecord(
            id=str(row["id"]),
            phone=str(row["phone"]),
            name=row.get("name"),
        )

    def get_or_create_customer(
        self,
        tenant_id: str,
        phone: str,
        name: str | None,
    ) -> CustomerRecord:
        trimmed_phone = phone.strip()
        existing = self.find_customer(tenant_id, trimmed_phone)
        if existing is not None:
            if name is not None and name.strip() and (existing.name or "").strip() != name.strip():
                updated = (
                    self._client.table("customers")
                    .update({"name": name.strip()})
                    .eq("tenant_id", tenant_id)
                    .eq("id", existing.id)
                    .execute()
                )
                row = (updated.data or [{}])[0]
                return CustomerRecord(
                    id=str(row.get("id", existing.id)),
                    phone=str(row.get("phone", existing.phone)),
                    name=row.get("name"),
                )
            return existing

        payload: dict[str, Any] = {
            "tenant_id": tenant_id,
            "phone": trimmed_phone,
        }
        if name is not None and name.strip():
            payload["name"] = name.strip()

        try:
            inserted = self._client.table("customers").insert(payload).execute()
        except APIError as exc:
            if exc.code == "23505":
                refetched = self.find_customer(tenant_id, trimmed_phone)
                if refetched is not None:
                    return refetched
            raise

        row = (inserted.data or [{}])[0]
        return CustomerRecord(
            id=str(row["id"]),
            phone=str(row["phone"]),
            name=row.get("name"),
        )

    def find_available_slots(
        self,
        tenant_id: str,
        staff_id: str,
        service_duration_minutes: int,
        target_date: date,
        staff_display_name: str,
        timezone_name: str,
        day_hours: tuple[time, time] | None,
    ) -> list[SlotCandidate]:
        if day_hours is None:
            return []

        open_time, close_time = day_hours
        day_start_utc, day_end_utc = local_day_bounds_utc(target_date, timezone_name)
        tz = _timezone(timezone_name)

        response = (
            self._client.table("bookings")
            .select("start_time, end_time")
            .eq("tenant_id", tenant_id)
            .eq("staff_id", staff_id)
            .in_("status", list(_ACTIVE_BOOKING_STATUSES))
            .lt("start_time", day_end_utc.isoformat())
            .gt("end_time", day_start_utc.isoformat())
            .execute()
        )
        existing = response.data or []
        busy: list[tuple[datetime, datetime]] = []
        for row in existing:
            busy.append(
                (
                    _parse_timestamptz(row["start_time"]),
                    _parse_timestamptz(row["end_time"]),
                )
            )

        candidates: list[SlotCandidate] = []
        slot_start_local = datetime.combine(target_date, open_time, tzinfo=tz)
        close_local = datetime.combine(target_date, close_time, tzinfo=tz)
        step = timedelta(minutes=SLOT_GRANULARITY_MINUTES)
        duration = timedelta(minutes=service_duration_minutes)
        now_local = datetime.now(tz)
        skip_past = target_date == now_local.date()

        while slot_start_local + duration <= close_local:
            if skip_past and slot_start_local < now_local:
                slot_start_local += step
                continue
            slot_end_local = slot_start_local + duration
            start_utc = slot_start_local.astimezone(timezone.utc)
            end_utc = slot_end_local.astimezone(timezone.utc)
            if not _overlaps_any(start_utc, end_utc, busy):
                candidates.append(
                    SlotCandidate(
                        date=target_date.isoformat(),
                        time=slot_start_local.strftime("%H:%M"),
                        staff=staff_display_name,
                    )
                )
            slot_start_local += step

        return candidates

    def create_booking(
        self,
        tenant_id: str,
        service_id: str,
        staff_id: str,
        customer_id: str,
        start_time: datetime,
        end_time: datetime,
    ) -> BookingRecord:
        payload = {
            "tenant_id": tenant_id,
            "service_id": service_id,
            "staff_id": staff_id,
            "customer_id": customer_id,
            "start_time": start_time.isoformat(),
            "end_time": end_time.isoformat(),
            "status": "confirmed",
        }
        try:
            response = self._client.table("bookings").insert(payload).execute()
        except APIError as exc:
            if _is_slot_conflict_error(exc):
                raise SlotConflictError(str(exc.message)) from exc
            raise

        row = (response.data or [{}])[0]
        return _booking_from_row(row)

    def find_cancelable_booking(
        self,
        tenant_id: str,
        customer_id: str,
        target_date: date,
        timezone_name: str,
    ) -> BookingRecord | None:
        day_start_utc, day_end_utc = local_day_bounds_utc(target_date, timezone_name)
        response = (
            self._client.table("bookings")
            .select(
                "id, service_id, staff_id, customer_id, start_time, end_time, status"
            )
            .eq("tenant_id", tenant_id)
            .eq("customer_id", customer_id)
            .eq("status", "confirmed")
            .gte("start_time", day_start_utc.isoformat())
            .lt("start_time", day_end_utc.isoformat())
            .order("start_time")
            .execute()
        )
        rows = response.data or []
        if not rows:
            return None
        if len(rows) > 1:
            logger.warning(
                "Multiple cancelable bookings for customer %s on %s; using soonest",
                customer_id,
                target_date.isoformat(),
            )
        return _booking_from_row(rows[0])

    def find_upcoming_bookings(
        self,
        tenant_id: str,
        customer_id: str,
        timezone_name: str,
    ) -> list[BookingRecord]:
        tz = _timezone(timezone_name)
        now_utc = datetime.now(tz).astimezone(timezone.utc)
        response = (
            self._client.table("bookings")
            .select(
                "id, service_id, staff_id, customer_id, start_time, end_time, status"
            )
            .eq("tenant_id", tenant_id)
            .eq("customer_id", customer_id)
            .eq("status", "confirmed")
            .gt("start_time", now_utc.isoformat())
            .order("start_time")
            .execute()
        )
        rows = response.data or []
        return [_booking_from_row(row) for row in rows]

    def get_service_by_id(
        self,
        tenant_id: str,
        service_id: str,
    ) -> ServiceRecord | None:
        response = (
            self._client.table("services")
            .select(
                "id, name, duration_minutes, price, price_min, price_max, "
                "price_unit, category, requires_consultation"
            )
            .eq("tenant_id", tenant_id)
            .eq("id", service_id)
            .maybe_single()
            .execute()
        )
        row = _maybe_single_data(response)
        if not row:
            return None
        return _service_from_row(row)

    def get_services_by_ids(
        self,
        tenant_id: str,
        service_ids: list[str],
    ) -> dict[str, ServiceRecord]:
        """Fetch multiple services in one query; return id -> ServiceRecord."""
        unique_ids = list(dict.fromkeys(service_ids))
        if not unique_ids:
            return {}
        response = (
            self._client.table("services")
            .select(
                "id, name, duration_minutes, price, price_min, price_max, "
                "price_unit, category, requires_consultation"
            )
            .eq("tenant_id", tenant_id)
            .in_("id", unique_ids)
            .execute()
        )
        rows = response.data or []
        return {str(row["id"]): _service_from_row(row) for row in rows}

    def cancel_booking(self, tenant_id: str, booking_id: str) -> BookingRecord:
        response = (
            self._client.table("bookings")
            .update({"status": "cancelled"})
            .eq("tenant_id", tenant_id)
            .eq("id", booking_id)
            .execute()
        )
        rows = response.data or []
        if not rows:
            raise BookingNotFoundError(f"Booking not found: {booking_id}")
        return _booking_from_row(rows[0])


def _maybe_single_data(response: object) -> dict[str, Any] | None:
    if response is None:
        return None
    data = getattr(response, "data", None)
    if not data:
        return None
    if isinstance(data, dict):
        return data
    return None


def _optional_float(value: Any) -> float | None:
    if value is None:
        return None
    return float(value)


def _service_from_row(row: dict[str, Any]) -> ServiceRecord:
    category_raw = row.get("category")
    category = (
        str(category_raw).strip()
        if category_raw is not None and str(category_raw).strip()
        else "General"
    )
    return ServiceRecord(
        id=str(row["id"]),
        name=str(row["name"]),
        duration_minutes=int(row["duration_minutes"]),
        # deprecated — use price_min/price_max instead
        price=_optional_float(row.get("price")),
        price_min=_optional_float(row.get("price_min")),
        price_max=_optional_float(row.get("price_max")),
        price_unit=str(row["price_unit"]) if row.get("price_unit") is not None else None,
        category=category,
        requires_consultation=bool(row.get("requires_consultation") or False),
    )


def _booking_from_row(row: dict[str, Any]) -> BookingRecord:
    return BookingRecord(
        id=str(row["id"]),
        service_id=str(row["service_id"]),
        staff_id=str(row["staff_id"]),
        customer_id=str(row["customer_id"]) if row.get("customer_id") else None,
        start_time=_parse_timestamptz(row["start_time"]),
        end_time=_parse_timestamptz(row["end_time"]),
        status=str(row["status"]),
    )


def _parse_timestamptz(value: str) -> datetime:
    normalized = value.replace("Z", "+00:00")
    parsed = datetime.fromisoformat(normalized)
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _overlaps_any(
    start: datetime,
    end: datetime,
    intervals: list[tuple[datetime, datetime]],
) -> bool:
    for busy_start, busy_end in intervals:
        if start < busy_end and end > busy_start:
            return True
    return False


def _is_slot_conflict_error(exc: APIError) -> bool:
    if exc.code == "23P01":
        return True
    message = (exc.message or "").lower()
    details = (exc.details or "").lower()
    combined = f"{message} {details}"
    return "exclusion" in combined or "no_overlapping_bookings" in combined
