import logging
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from postgrest.exceptions import APIError
from supabase import Client

from app.core.business_hours import BUSINESS_CLOSE, BUSINESS_OPEN
from app.db.booking_time import _timezone, local_day_bounds_utc
from app.db.supabase_client import get_supabase_client

logger = logging.getLogger(__name__)
SLOT_GRANULARITY_MINUTES = 30
_ACTIVE_BOOKING_STATUSES = ("held", "confirmed")


class SlotConflictError(Exception):
    """Raised when insert violates no_overlapping_bookings."""


class BookingNotFoundError(Exception):
    """Raised when a booking row is missing for the given tenant."""


@dataclass(frozen=True)
class ServiceRecord:
    id: str
    name: str
    duration_minutes: int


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

    def find_service_by_name(self, tenant_id: str, name: str) -> ServiceRecord | None:
        trimmed = name.strip()
        if not trimmed:
            return None
        response = (
            self._client.table("services")
            .select("id, name, duration_minutes")
            .eq("tenant_id", tenant_id)
            .eq("is_active", True)
            .ilike("name", trimmed)
            .limit(1)
            .execute()
        )
        rows = response.data or []
        if not rows:
            return None
        row = rows[0]
        return ServiceRecord(
            id=str(row["id"]),
            name=str(row["name"]),
            duration_minutes=int(row["duration_minutes"]),
        )

    def get_default_staff(self, tenant_id: str) -> StaffRecord | None:
        # TODO: once multi-stylist tenants are supported, resolve via booking.staff text match
        # or customers.primary_staff_id instead of assuming a single row.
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
    ) -> list[SlotCandidate]:
        # TODO: per-tenant open/close — global defaults live in app/core/business_hours.py.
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
        slot_start_local = datetime.combine(target_date, BUSINESS_OPEN, tzinfo=tz)
        close_local = datetime.combine(target_date, BUSINESS_CLOSE, tzinfo=tz)
        step = timedelta(minutes=SLOT_GRANULARITY_MINUTES)
        duration = timedelta(minutes=service_duration_minutes)

        total_window_slots = 0
        slots_blocked_by_busy = 0

        while slot_start_local + duration <= close_local:
            total_window_slots += 1
            slot_end_local = slot_start_local + duration
            start_utc = slot_start_local.astimezone(timezone.utc)
            end_utc = slot_end_local.astimezone(timezone.utc)
            if _overlaps_any(start_utc, end_utc, busy):
                slots_blocked_by_busy += 1
            else:
                candidates.append(
                    SlotCandidate(
                        date=target_date.isoformat(),
                        time=slot_start_local.strftime("%H:%M"),
                        staff=staff_display_name,
                    )
                )
            slot_start_local += step

        # TEMPORARY debug logging: slot search window and availability
        zero_reason: str | None = None
        if total_window_slots == 0:
            zero_reason = "no_open_window"
        elif len(candidates) == 0:
            zero_reason = "all_slots_busy"
        logger.warning(
            "[DEBUG booking pipeline] find_available_slots: target_date=%s "
            "timezone_name=%r business_open=%s business_close=%s "
            "service_duration_minutes=%s slot_granularity_minutes=%s "
            "existing_busy_intervals=%s total_window_slots=%s "
            "slots_blocked_by_busy=%s available_candidates=%s zero_reason=%s",
            target_date.isoformat(),
            timezone_name,
            BUSINESS_OPEN.strftime("%H:%M"),
            BUSINESS_CLOSE.strftime("%H:%M"),
            service_duration_minutes,
            SLOT_GRANULARITY_MINUTES,
            len(busy),
            total_window_slots,
            slots_blocked_by_busy,
            len(candidates),
            zero_reason,
        )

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
            .select("id, name, duration_minutes")
            .eq("tenant_id", tenant_id)
            .eq("id", service_id)
            .maybe_single()
            .execute()
        )
        row = _maybe_single_data(response)
        if not row:
            return None
        return ServiceRecord(
            id=str(row["id"]),
            name=str(row["name"]),
            duration_minutes=int(row["duration_minutes"]),
        )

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
