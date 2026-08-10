import logging
import time
from datetime import date, datetime, timedelta, timezone, tzinfo
from typing import Any

from zoneinfo import ZoneInfo

from app.core.business_hours import CLOSE_HOUR, OPEN_HOUR, resolve_day_hours
from app.core.session_manager.context import SessionContext
from app.services.service_price_formatting import format_service_price
from app.db.booking_repository import (
    BookingNotFoundError,
    BookingRepository,
    ServiceRecord,
    SlotCandidate,
    SlotConflictError,
)
from app.db.tenant_timezone_cache import get_cached_tenant_timezone
from app.db.booking_time import booking_window_to_utc
from app.schemas.action import (
    ActionErrorCode,
    ActionExecutionError,
    ActionSummary,
    InvalidBookingField,
)
from app.schemas.enums.action import ActionEnum
from app.schemas.state import BookingState

logger = logging.getLogger(__name__)

_BOOKING_COMMANDS = frozenset(
    {
        ActionEnum.SEARCH_SLOTS,
        ActionEnum.RECOMMEND_SLOTS,
        ActionEnum.CONFIRM_BOOKING,
        ActionEnum.CREATE_BOOKING,
        ActionEnum.FIND_CANCELABLE_BOOKING,
        ActionEnum.CANCEL_BOOKING,
        ActionEnum.LOOKUP_SERVICE_PRICE,
        ActionEnum.VALIDATE_SERVICE,
    }
)
_RECOMMEND_HORIZON_DAYS = 14
_RECOMMEND_MAX_SLOTS = 5
_SEARCH_NEARBY_MAX_SLOTS = 3



class AmbiguousServiceError(Exception):
    """Raised when a service name matches multiple catalog entries."""

    def __init__(self, candidates: list[ServiceRecord]) -> None:
        self.candidates = candidates
        super().__init__(f"Ambiguous service: {len(candidates)} candidates")


class BookingAction:
    """Booking-side effects backed by Supabase."""

    def __init__(self, repository: BookingRepository) -> None:
        self._repository = repository

    def execute(
        self,
        command_type: ActionEnum,
        context: SessionContext,
        input_data: dict[str, Any],
        started: float,
    ) -> ActionSummary:
        if command_type not in _BOOKING_COMMANDS:
            raise ValueError(f"Not a booking command: {command_type}")
        try:
            if command_type == ActionEnum.SEARCH_SLOTS:
                result = self.search_slots(context)
            elif command_type == ActionEnum.RECOMMEND_SLOTS:
                result = self.recommend_slots(context)
            elif command_type == ActionEnum.CONFIRM_BOOKING:
                result = self.confirm_booking_preview(context)
            elif command_type == ActionEnum.CREATE_BOOKING:
                result = self.create_booking(context)
            elif command_type == ActionEnum.FIND_CANCELABLE_BOOKING:
                result = self.find_cancelable_booking_for_confirmation(context)
            elif command_type == ActionEnum.LOOKUP_SERVICE_PRICE:
                result = self.lookup_service_price(context)
            elif command_type == ActionEnum.VALIDATE_SERVICE:
                result = self.validate_service(context)
            else:
                booking_id = context.state.pending_cancel_booking_id
                result = self.cancel_booking(context, booking_id)
        except AmbiguousServiceError as exc:
            duration_ms = int((time.perf_counter() - started) * 1000)
            if command_type in (
                ActionEnum.SEARCH_SLOTS,
                ActionEnum.RECOMMEND_SLOTS,
                ActionEnum.LOOKUP_SERVICE_PRICE,
                ActionEnum.VALIDATE_SERVICE,
            ):
                return ActionSummary(
                    command_type=command_type,
                    input=input_data,
                    success=True,
                    result_summary={
                        "ambiguous_services": [
                            {
                                "id": candidate.id,
                                "name": candidate.name,
                                "price_text": format_service_price(candidate),
                            }
                            for candidate in exc.candidates
                        ]
                    },
                    duration_ms=duration_ms,
                    error=None,
                )
            return ActionSummary(
                command_type=command_type,
                input=input_data,
                success=False,
                result_summary=None,
                duration_ms=duration_ms,
                error="Ambiguous service",
                error_code=ActionErrorCode.VALIDATION_FAILED,
                invalid_field="service",
            )
        except ActionExecutionError as exc:
            duration_ms = int((time.perf_counter() - started) * 1000)
            return ActionSummary(
                command_type=command_type,
                input=input_data,
                success=False,
                result_summary=None,
                duration_ms=duration_ms,
                error=str(exc),
                error_code=exc.error_code,
                invalid_field=exc.invalid_field,
            )
        except Exception as exc:
            logger.exception("Unexpected booking action failure: %s", command_type)
            duration_ms = int((time.perf_counter() - started) * 1000)
            return ActionSummary(
                command_type=command_type,
                input=input_data,
                success=False,
                result_summary=None,
                duration_ms=duration_ms,
                error=type(exc).__name__,
                error_code=ActionErrorCode.SYSTEM_ERROR,
            )

        duration_ms = int((time.perf_counter() - started) * 1000)
        return ActionSummary(
            command_type=command_type,
            input=input_data,
            success=True,
            result_summary=result,
            duration_ms=duration_ms,
            error=None,
        )

    def search_slots(self, context: SessionContext) -> list[dict[str, str]]:
        booking = context.state.booking
        self._validate_booking_for_search(booking)
        tenant_id = self._require_tenant_id(context)
        timezone = self._require_tenant_timezone(tenant_id)
        self._validate_date_not_past(booking, timezone)
        service = self._resolve_service(tenant_id, booking)
        staff = self._resolve_staff(tenant_id)
        target_date = self._parse_booking_date(booking)
        business_hours = self._repository.get_tenant_business_hours(tenant_id)
        day_hours = resolve_day_hours(business_hours, target_date)
        slots = self._repository.find_available_slots(
            tenant_id,
            staff.id,
            service.duration_minutes,
            target_date,
            staff.name,
            timezone,
            day_hours,
        )
        if not slots:
            if day_hours is None:
                raise ActionExecutionError(
                    "Salon is closed on this day",
                    error_code=ActionErrorCode.UNAVAILABLE,
                )
            raise ActionExecutionError(
                "No availability that day",
                error_code=ActionErrorCode.FULLY_BOOKED,
            )
        selected = self._select_slots_for_requested_time(slots, booking.time or "")
        return [
            {"date": slot.date, "time": slot.time, "staff": slot.staff}
            for slot in selected
        ]

    def recommend_slots(self, context: SessionContext) -> list[dict[str, str]]:
        """Find the soonest day (within horizon) that still has open slots."""
        booking = context.state.booking
        self._require_fields(booking, service=True)
        tenant_id = self._require_tenant_id(context)
        timezone_name = self._require_tenant_timezone(tenant_id)
        service = self._resolve_service(tenant_id, booking)
        staff = self._resolve_staff(tenant_id)
        business_hours = self._repository.get_tenant_business_hours(tenant_id)
        tz = ZoneInfo(timezone_name)
        today = datetime.now(tz).date()

        for offset in range(0, _RECOMMEND_HORIZON_DAYS + 1):
            target_date = today + timedelta(days=offset)
            day_hours = resolve_day_hours(business_hours, target_date)
            if day_hours is None:
                continue
            slots = self._repository.find_available_slots(
                tenant_id,
                staff.id,
                service.duration_minutes,
                target_date,
                staff.name,
                timezone_name,
                day_hours,
            )
            if slots:
                limited = slots[:_RECOMMEND_MAX_SLOTS]
                return [
                    {"date": slot.date, "time": slot.time, "staff": slot.staff}
                    for slot in limited
                ]

        raise ActionExecutionError(
            "No availability in recommendation horizon",
            error_code=ActionErrorCode.FULLY_BOOKED,
        )

    def confirm_booking_preview(self, context: SessionContext) -> dict[str, Any]:
        """Validate booking fields and return a preview without writing to the DB."""
        booking = context.state.booking
        self._validate_booking_for_create(booking)
        tenant_id = self._require_tenant_id(context)
        timezone = self._require_tenant_timezone(tenant_id)
        self._validate_date_not_past(booking, timezone)
        service = self._resolve_service(tenant_id, booking)
        staff = self._resolve_staff(tenant_id)
        return {
            "service": service.name,
            "price_text": format_service_price(service),
            "date": booking.date,
            "time": booking.time,
            "staff": staff.name,
        }

    def create_booking(self, context: SessionContext) -> dict[str, Any]:
        booking = context.state.booking
        self._validate_booking_for_create(booking)
        tenant_id = self._require_tenant_id(context)
        timezone = self._require_tenant_timezone(tenant_id)
        self._validate_date_not_past(booking, timezone)
        service = self._resolve_service(tenant_id, booking)
        staff = self._resolve_staff(tenant_id)
        customer = self._resolve_customer_for_create(context)
        start_time, end_time = booking_window_to_utc(
            booking.date or "",
            booking.time or "",
            service.duration_minutes,
            timezone,
        )
        try:
            record = self._repository.create_booking(
                tenant_id,
                service.id,
                staff.id,
                customer.id,
                start_time,
                end_time,
            )
        except SlotConflictError as exc:
            raise ActionExecutionError(
                "Slot conflict on insert",
                error_code=ActionErrorCode.SLOT_CONFLICT,
            ) from exc

        return {
            "booking_id": record.id,
            "status": record.status,
            "service": service.name,
            "price_text": format_service_price(service),
            "date": booking.date,
            "time": booking.time,
            "staff": staff.name,
            "customer_id": customer.id,
        }

    def find_cancelable_booking_for_confirmation(
        self,
        context: SessionContext,
    ) -> dict[str, Any]:
        tenant_id = self._require_tenant_id(context)
        customer = self._resolve_customer_for_cancel(context)
        timezone_name = self._require_tenant_timezone(tenant_id)
        records = self._repository.find_upcoming_bookings(
            tenant_id,
            customer.id,
            timezone_name,
        )
        service_ids = list(dict.fromkeys(record.service_id for record in records))
        services_by_id = self._repository.get_services_by_ids(
            tenant_id,
            service_ids,
        )
        bookings: list[dict[str, str]] = []
        for record in records:
            service = services_by_id.get(record.service_id)
            service_name = service.name if service is not None else "appointment"
            bookings.append(
                {
                    "booking_id": record.id,
                    "service": service_name,
                    "date": self._format_booking_local_date(
                        record.start_time,
                        timezone_name,
                    ),
                    "time": self._format_booking_local_time(
                        record.start_time,
                        timezone_name,
                    ),
                }
            )
        return {
            "bookings": bookings,
            "customer": {
                "id": customer.id,
                "name": customer.name,
                "phone": customer.phone,
            },
        }

    def cancel_booking(
        self,
        context: SessionContext,
        booking_id: str | None,
    ) -> dict[str, Any]:
        if booking_id is None or not str(booking_id).strip():
            raise ActionExecutionError(
                "Missing booking id for cancel",
                error_code=ActionErrorCode.VALIDATION_FAILED,
                invalid_field="date",
            )
        tenant_id = self._require_tenant_id(context)
        booking = context.state.booking
        try:
            record = self._repository.cancel_booking(tenant_id, booking_id.strip())
        except BookingNotFoundError as exc:
            raise ActionExecutionError(
                "Cancel booking failed",
                error_code=ActionErrorCode.SYSTEM_ERROR,
            ) from exc

        return {
            "booking_id": record.id,
            "status": record.status,
            "service": booking.service,
            "date": booking.date,
            "time": booking.time,
        }

    def lookup_service_price(self, context: SessionContext) -> dict[str, str]:
        booking = context.state.booking
        tenant_id = self._require_tenant_id(context)
        service = self._resolve_service(tenant_id, booking)
        return {
            "service": service.name,
            "price_text": format_service_price(service),
            "duration_minutes": str(service.duration_minutes),
        }

    def validate_service(self, context: SessionContext) -> dict[str, str]:
        """Resolve booking.service against the catalog (no DB writes / no price)."""
        booking = context.state.booking
        tenant_id = self._require_tenant_id(context)
        service = self._resolve_service(tenant_id, booking)
        return {"service": service.name}

    @staticmethod
    def _resolve_tzinfo(timezone_name: str) -> tzinfo:
        normalized = timezone_name.strip()
        if normalized in {"UTC", "Etc/UTC", "Z"}:
            return timezone.utc
        return ZoneInfo(normalized)

    @staticmethod
    def _format_booking_local_date(start_time: datetime, timezone_name: str) -> str:
        local = start_time.astimezone(BookingAction._resolve_tzinfo(timezone_name))
        return local.strftime("%Y-%m-%d")

    @staticmethod
    def _format_booking_local_time(start_time: datetime, timezone_name: str) -> str:
        local = start_time.astimezone(BookingAction._resolve_tzinfo(timezone_name))
        return local.strftime("%H:%M")

    def _resolve_service(self, tenant_id: str, booking: BookingState):
        name = (booking.service or "").strip()
        service = self._repository.find_service_by_name(tenant_id, name)
        if service is not None:
            return service

        candidates = self._repository.find_services_by_partial_name(tenant_id, name)
        if not candidates:
            raise ActionExecutionError(
                "Service not offered",
                error_code=ActionErrorCode.VALIDATION_FAILED,
                invalid_field="service",
            )
        if len(candidates) == 1:
            return candidates[0]
        raise AmbiguousServiceError(candidates)

    def _resolve_staff(self, tenant_id: str):
        staff = self._repository.get_default_staff(tenant_id)
        if staff is None:
            raise ActionExecutionError(
                "No active staff configured for tenant",
                error_code=ActionErrorCode.SYSTEM_ERROR,
            )
        return staff

    def _resolve_customer_for_create(self, context: SessionContext):
        phone = context.state.customer.phone
        if phone is None or not phone.strip():
            raise ActionExecutionError(
                "Missing customer phone for booking",
                error_code=ActionErrorCode.VALIDATION_FAILED,
                invalid_field="phone",
            )
        tenant_id = self._require_tenant_id(context)
        return self._repository.get_or_create_customer(
            tenant_id,
            phone,
            context.state.customer.name,
        )

    def _resolve_customer_for_cancel(self, context: SessionContext):
        phone = context.state.customer.phone
        if phone is None or not phone.strip():
            raise ActionExecutionError(
                "Missing customer phone for cancel",
                error_code=ActionErrorCode.VALIDATION_FAILED,
                invalid_field="phone",
            )
        tenant_id = self._require_tenant_id(context)
        customer = self._repository.find_customer(tenant_id, phone)
        if customer is None:
            raise ActionExecutionError(
                "Customer not found for cancel",
                error_code=ActionErrorCode.VALIDATION_FAILED,
                invalid_field="phone",
            )
        return customer

    def _require_tenant_timezone(self, tenant_id: str) -> str:
        timezone = get_cached_tenant_timezone(tenant_id, repository=self._repository)
        if timezone is None:
            raise ActionExecutionError(
                "Tenant timezone not found",
                error_code=ActionErrorCode.SYSTEM_ERROR,
            )
        return timezone

    @staticmethod
    def _require_tenant_id(context: SessionContext) -> str:
        raw = context.tenant_id
        if raw is None or not raw.strip():
            raise ActionExecutionError(
                "Session has no tenant_id",
                error_code=ActionErrorCode.SYSTEM_ERROR,
            )
        return raw.strip()

    @staticmethod
    def _time_to_minutes(time_text: str) -> int | None:
        normalized = time_text.strip()
        if len(normalized) >= 5 and normalized[2] == ":":
            normalized = normalized[:5]
        try:
            parsed = datetime.strptime(normalized, "%H:%M")
        except ValueError:
            return None
        return parsed.hour * 60 + parsed.minute

    @classmethod
    def _select_slots_for_requested_time(
        cls,
        slots: list[SlotCandidate],
        requested_time: str,
    ) -> list[SlotCandidate]:
        """Return the exact match, or the nearest nearby openings."""
        requested_minutes = cls._time_to_minutes(requested_time)
        if requested_minutes is None:
            return slots[:_SEARCH_NEARBY_MAX_SLOTS]

        for slot in slots:
            slot_minutes = cls._time_to_minutes(slot.time)
            if slot_minutes == requested_minutes:
                return [slot]

        ranked = sorted(
            slots,
            key=lambda slot: (
                abs((cls._time_to_minutes(slot.time) or 0) - requested_minutes),
                cls._time_to_minutes(slot.time) or 0,
            ),
        )
        nearest = ranked[:_SEARCH_NEARBY_MAX_SLOTS]
        nearest.sort(key=lambda slot: cls._time_to_minutes(slot.time) or 0)
        return nearest

    @staticmethod
    def _parse_booking_date(booking: BookingState) -> date:
        raw = booking.date
        if raw is None:
            raise ActionExecutionError(
                "Missing date",
                error_code=ActionErrorCode.VALIDATION_FAILED,
                invalid_field="date",
            )
        try:
            return date.fromisoformat(raw.strip())
        except ValueError as exc:
            raise ActionExecutionError(
                "Invalid date format",
                error_code=ActionErrorCode.VALIDATION_FAILED,
                invalid_field="date",
            ) from exc

    @staticmethod
    def _validate_booking_for_search(booking: BookingState) -> None:
        BookingAction._require_fields(
            booking,
            service=True,
            date=True,
            time=True,
        )
        BookingAction._validate_time_window(booking)

    @staticmethod
    def _validate_booking_for_create(booking: BookingState) -> None:
        BookingAction._require_fields(
            booking,
            service=True,
            date=True,
            time=True,
        )
        BookingAction._validate_time_window(booking)

    @staticmethod
    def _require_fields(
        booking: BookingState,
        *,
        service: bool = False,
        date: bool = False,
        time: bool = False,
        staff: bool = False,
    ) -> None:
        checks: list[tuple[bool, InvalidBookingField, str]] = [
            (service, "service", "Missing service"),
            (date, "date", "Missing date"),
            (time, "time", "Missing time"),
            (staff, "staff", "Missing staff"),
        ]
        for required, field, message in checks:
            if required and not BookingAction._has_value(getattr(booking, field)):
                raise ActionExecutionError(
                    message,
                    error_code=ActionErrorCode.VALIDATION_FAILED,
                    invalid_field=field,
                )

    @staticmethod
    def _validate_date_not_past(booking: BookingState, timezone_name: str) -> None:
        raw = booking.date
        if raw is None:
            return
        try:
            parsed = date.fromisoformat(raw.strip())
        except ValueError as exc:
            raise ActionExecutionError(
                "Invalid date format",
                error_code=ActionErrorCode.VALIDATION_FAILED,
                invalid_field="date",
            ) from exc
        today = datetime.now(BookingAction._resolve_tzinfo(timezone_name)).date()
        if parsed < today:
            raise ActionExecutionError(
                "Date is in the past",
                error_code=ActionErrorCode.VALIDATION_FAILED,
                invalid_field="date",
            )

    @staticmethod
    def _validate_time_window(booking: BookingState) -> None:
        raw = booking.time
        if raw is None:
            return
        stripped = raw.strip()
        try:
            parsed = datetime.strptime(stripped, "%H:%M").time()
        except ValueError as exc:
            raise ActionExecutionError(
                "Invalid time format",
                error_code=ActionErrorCode.VALIDATION_FAILED,
                invalid_field="time",
            ) from exc
        if parsed.hour < OPEN_HOUR or parsed.hour >= CLOSE_HOUR:
            raise ActionExecutionError(
                "Outside business hours",
                error_code=ActionErrorCode.VALIDATION_FAILED,
                invalid_field="time",
            )

    @staticmethod
    def _has_value(value: str | None) -> bool:
        return value is not None and value.strip() != ""
