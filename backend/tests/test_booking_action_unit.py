"""Unit tests for BookingAction with a stub repository (no Supabase)."""

import time
from datetime import date, datetime, timedelta, timezone, tzinfo
from typing import Any
from unittest.mock import MagicMock
from zoneinfo import ZoneInfo

import pytest

from app.core.actions.booking import BookingAction
from app.core.session_manager.context import SessionContext
from app.db.booking_repository import (
    BookingRecord,
    CustomerRecord,
    ServiceRecord,
    SlotCandidate,
    SlotConflictError,
    StaffRecord,
)
from app.schemas.action import ActionErrorCode
from app.schemas.enums.action import ActionEnum
from app.schemas.enums.stage import StageEnum
from app.schemas.state import BookingState, CustomerState, StateSnapshot

# Fixed UTC instant used by timezone-boundary past-date tests.
# Pacific/Kiritimati (UTC+14) local date: 2026-08-08
# Etc/GMT+12 (UTC-12; IANA sign is inverted) local date: 2026-08-06
_FROZEN_UTC = datetime(2026, 8, 7, 10, 0, 0, tzinfo=timezone.utc)


class _FixedDatetime:
    """Stub so booking.datetime.now(tz) is frozen without adding freezegun."""

    @classmethod
    def now(cls, tz: tzinfo | None = None) -> datetime:
        if tz is None:
            return _FROZEN_UTC.replace(tzinfo=None)
        return _FROZEN_UTC.astimezone(tz)

    @staticmethod
    def strptime(date_string: str, format: str) -> datetime:
        return datetime.strptime(date_string, format)


def _future_date() -> str:
    return (date.today() + timedelta(days=21)).isoformat()


def _context(tenant_id: str = "tenant-1") -> SessionContext:
    return SessionContext(
        session_id="s1",
        tenant_id=tenant_id,
        turn_index=0,
        state=StateSnapshot(
            stage=StageEnum.CONFIRMING,
            booking=BookingState(
                service="Haircut",
                date=_future_date(),
                time="10:00",
            ),
            customer=CustomerState(
                phone="+15551234567",
                phone_confirmed=True,
                name="Pat",
            ),
            offered_slots=[],
            selected_slot_id="x",
        ),
    )


def _stub_repo() -> MagicMock:
    repo = MagicMock()
    repo.get_tenant_timezone.return_value = "UTC"
    repo.get_tenant_business_hours.return_value = None
    repo.find_service_by_name.return_value = ServiceRecord(
        id="svc-1",
        name="Haircut",
        duration_minutes=60,
        price_min=30.0,
        price_max=30.0,
        price_unit="fixed",
    )
    repo.find_services_by_partial_name.return_value = []
    repo.get_default_staff.return_value = StaffRecord(id="staff-1", name="Alex")
    repo.find_available_slots.return_value = [
        SlotCandidate(date=_future_date(), time="10:00", staff="Alex"),
    ]
    repo.get_or_create_customer.return_value = CustomerRecord(
        id="cust-1",
        phone="+15551234567",
        name="Pat",
    )
    repo.find_customer.return_value = CustomerRecord(
        id="cust-1",
        phone="+15551234567",
        name="Pat",
    )
    return repo


def test_search_slots_service_not_found_unit():
    repo = _stub_repo()
    repo.find_service_by_name.return_value = None
    repo.find_services_by_partial_name.return_value = []
    action = BookingAction(repo)
    summary = action.execute(
        ActionEnum.SEARCH_SLOTS,
        _context(),
        {},
        time.perf_counter(),
    )
    assert summary.success is False
    assert summary.error_code == ActionErrorCode.VALIDATION_FAILED
    assert summary.invalid_field == "service"


def test_search_slots_exact_match_skips_partial_unit():
    repo = _stub_repo()
    action = BookingAction(repo)
    summary = action.execute(
        ActionEnum.SEARCH_SLOTS,
        _context(),
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    repo.find_service_by_name.assert_called_once()
    repo.find_services_by_partial_name.assert_not_called()


def test_search_slots_single_partial_match_auto_resolves_unit():
    repo = _stub_repo()
    repo.find_service_by_name.return_value = None
    repo.find_services_by_partial_name.return_value = [
        ServiceRecord(
            id="svc-men",
            name="Men's Haircut",
            duration_minutes=30,
            price_min=30.0,
            price_max=30.0,
            price_unit="fixed",
        ),
    ]
    action = BookingAction(repo)
    summary = action.execute(
        ActionEnum.SEARCH_SLOTS,
        _context(),
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert isinstance(summary.result_summary, list)
    repo.find_available_slots.assert_called_once()


def test_search_slots_ambiguous_services_unit():
    repo = _stub_repo()
    repo.find_service_by_name.return_value = None
    repo.find_services_by_partial_name.return_value = [
        ServiceRecord(
            id="svc-men",
            name="Men's Haircut",
            duration_minutes=30,
            price_min=30.0,
            price_max=30.0,
            price_unit="fixed",
        ),
        ServiceRecord(
            id="svc-women",
            name="Women's Haircut",
            duration_minutes=45,
            price_min=60.0,
            price_max=60.0,
            price_unit="fixed",
        ),
    ]
    action = BookingAction(repo)
    summary = action.execute(
        ActionEnum.SEARCH_SLOTS,
        _context(),
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert summary.result_summary == {
        "ambiguous_services": [
            {
                "id": "svc-men",
                "name": "Men's Haircut",
                "price_text": "$30",
            },
            {
                "id": "svc-women",
                "name": "Women's Haircut",
                "price_text": "$60",
            },
        ]
    }
    repo.find_available_slots.assert_not_called()


def test_lookup_service_price_ambiguous_services_unit():
    repo = _stub_repo()
    repo.find_service_by_name.return_value = None
    repo.find_services_by_partial_name.return_value = [
        ServiceRecord(
            id="svc-men",
            name="Men's Haircut",
            duration_minutes=30,
            price_min=30.0,
            price_max=30.0,
            price_unit="fixed",
        ),
        ServiceRecord(
            id="svc-women",
            name="Women's Haircut",
            duration_minutes=45,
            price_min=60.0,
            price_max=60.0,
            price_unit="fixed",
        ),
    ]
    action = BookingAction(repo)
    summary = action.execute(
        ActionEnum.LOOKUP_SERVICE_PRICE,
        _context(),
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert "ambiguous_services" in summary.result_summary
    assert len(summary.result_summary["ambiguous_services"]) == 2


def test_validate_service_unique_unit():
    repo = _stub_repo()
    action = BookingAction(repo)
    summary = action.execute(
        ActionEnum.VALIDATE_SERVICE,
        _context(),
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert summary.result_summary == {"service": "Haircut"}
    repo.find_service_by_name.assert_called_once()


def test_validate_service_ambiguous_services_unit():
    repo = _stub_repo()
    repo.find_service_by_name.return_value = None
    repo.find_services_by_partial_name.return_value = [
        ServiceRecord(
            id="svc-men",
            name="Men's Haircut",
            duration_minutes=30,
            price_min=30.0,
            price_max=30.0,
            price_unit="fixed",
        ),
        ServiceRecord(
            id="svc-women",
            name="Women's Haircut",
            duration_minutes=45,
            price_min=60.0,
            price_max=60.0,
            price_unit="fixed",
        ),
    ]
    action = BookingAction(repo)
    summary = action.execute(
        ActionEnum.VALIDATE_SERVICE,
        _context(),
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert "ambiguous_services" in summary.result_summary
    assert len(summary.result_summary["ambiguous_services"]) == 2


def test_create_booking_success_unit():
    repo = _stub_repo()
    repo.create_booking.return_value = BookingRecord(
        id="b1",
        service_id="svc-1",
        staff_id="staff-1",
        customer_id="cust-1",
        start_time=MagicMock(),
        end_time=MagicMock(),
        status="confirmed",
    )
    action = BookingAction(repo)
    summary = action.execute(
        ActionEnum.CREATE_BOOKING,
        _context(),
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert summary.result_summary["customer_id"] == "cust-1"
    assert summary.result_summary["service"] == "Haircut"
    assert summary.result_summary["price_text"] == "$30"
    repo.create_booking.assert_called_once()


def test_confirm_booking_preview_does_not_write_unit():
    repo = _stub_repo()
    action = BookingAction(repo)
    summary = action.execute(
        ActionEnum.CONFIRM_BOOKING,
        _context(),
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert summary.result_summary == {
        "service": "Haircut",
        "price_text": "$30",
        "date": _future_date(),
        "time": "10:00",
        "staff": "Alex",
    }
    repo.create_booking.assert_not_called()
    repo.get_or_create_customer.assert_not_called()


def test_create_booking_ambiguous_service_fails_unit():
    repo = _stub_repo()
    repo.find_service_by_name.return_value = None
    repo.find_services_by_partial_name.return_value = [
        ServiceRecord(
            id="svc-men",
            name="Men's Haircut",
            duration_minutes=30,
            price_min=30.0,
            price_max=30.0,
            price_unit="fixed",
        ),
        ServiceRecord(
            id="svc-women",
            name="Women's Haircut",
            duration_minutes=45,
            price_min=60.0,
            price_max=60.0,
            price_unit="fixed",
        ),
    ]
    action = BookingAction(repo)
    summary = action.execute(
        ActionEnum.CREATE_BOOKING,
        _context(),
        {},
        time.perf_counter(),
    )
    assert summary.success is False
    assert summary.error_code == ActionErrorCode.VALIDATION_FAILED
    assert summary.invalid_field == "service"
    repo.create_booking.assert_not_called()


def test_search_slots_closed_day_unavailable_unit():
    repo = _stub_repo()
    repo.get_tenant_business_hours.return_value = {
        "mon": None,
        "tue": None,
        "wed": None,
        "thu": None,
        "fri": None,
        "sat": None,
        "sun": None,
    }
    repo.find_available_slots.return_value = []
    action = BookingAction(repo)
    summary = action.execute(
        ActionEnum.SEARCH_SLOTS,
        _context(),
        {},
        time.perf_counter(),
    )
    assert summary.success is False
    assert summary.error_code == ActionErrorCode.UNAVAILABLE
    assert summary.invalid_field is None
    assert summary.error == "Salon is closed on this day"


def test_search_slots_open_but_full_fully_booked_unit():
    repo = _stub_repo()
    repo.get_tenant_business_hours.return_value = None  # fallback open hours
    repo.find_available_slots.return_value = []
    action = BookingAction(repo)
    summary = action.execute(
        ActionEnum.SEARCH_SLOTS,
        _context(),
        {},
        time.perf_counter(),
    )
    assert summary.success is False
    assert summary.error_code == ActionErrorCode.FULLY_BOOKED
    assert summary.invalid_field is None
    assert summary.error == "No availability that day"


def test_search_slots_exact_requested_time_returns_only_match_unit():
    repo = _stub_repo()
    day = _future_date()
    repo.find_available_slots.return_value = [
        SlotCandidate(date=day, time=f"{hour:02d}:00", staff="Alex")
        for hour in range(10, 18)
    ]
    action = BookingAction(repo)
    context = _context()
    context.state.booking.time = "14:00"
    summary = action.execute(
        ActionEnum.SEARCH_SLOTS,
        context,
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert summary.result_summary == [
        {"date": day, "time": "14:00", "staff": "Alex"},
    ]


def test_search_slots_nearby_when_requested_time_unavailable_unit():
    repo = _stub_repo()
    day = _future_date()
    # No 14:00 — closest should be 13:00, 15:00, and 12:00.
    repo.find_available_slots.return_value = [
        SlotCandidate(date=day, time="10:00", staff="Alex"),
        SlotCandidate(date=day, time="12:00", staff="Alex"),
        SlotCandidate(date=day, time="13:00", staff="Alex"),
        SlotCandidate(date=day, time="15:00", staff="Alex"),
        SlotCandidate(date=day, time="16:00", staff="Alex"),
        SlotCandidate(date=day, time="17:00", staff="Alex"),
    ]
    action = BookingAction(repo)
    context = _context()
    context.state.booking.time = "14:00"
    summary = action.execute(
        ActionEnum.SEARCH_SLOTS,
        context,
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert isinstance(summary.result_summary, list)
    assert [slot["time"] for slot in summary.result_summary] == [
        "12:00",
        "13:00",
        "15:00",
    ]


def test_create_booking_slot_conflict_unit():
    repo = _stub_repo()
    repo.create_booking.side_effect = SlotConflictError("overlap")
    action = BookingAction(repo)
    summary = action.execute(
        ActionEnum.CREATE_BOOKING,
        _context(),
        {},
        time.perf_counter(),
    )
    assert summary.success is False
    assert summary.error_code == ActionErrorCode.SLOT_CONFLICT


def test_create_booking_missing_phone_unit():
    repo = _stub_repo()
    action = BookingAction(repo)
    ctx = _context()
    ctx.state.customer.phone = None
    summary = action.execute(
        ActionEnum.CREATE_BOOKING,
        ctx,
        {},
        time.perf_counter(),
    )
    assert summary.success is False
    assert summary.invalid_field == "phone"


def test_cancel_no_booking_unit():
    repo = _stub_repo()
    repo.find_upcoming_bookings.return_value = []
    repo.get_services_by_ids.return_value = {}
    action = BookingAction(repo)
    summary = action.execute(
        ActionEnum.FIND_CANCELABLE_BOOKING,
        _context(),
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert summary.result_summary is not None
    assert summary.result_summary["bookings"] == []
    repo.find_upcoming_bookings.assert_called_once()
    repo.get_services_by_ids.assert_called_once_with("tenant-1", [])
    repo.get_service_by_id.assert_not_called()


def test_find_cancelable_batches_service_lookup_unit():
    repo = _stub_repo()
    start = datetime(2026, 9, 1, 15, 0, 0)
    repo.find_upcoming_bookings.return_value = [
        BookingRecord(
            id="bk-1",
            service_id="svc-1",
            staff_id="staff-1",
            customer_id="cust-1",
            start_time=start,
            end_time=start + timedelta(hours=1),
            status="confirmed",
        ),
        BookingRecord(
            id="bk-2",
            service_id="svc-2",
            staff_id="staff-1",
            customer_id="cust-1",
            start_time=start + timedelta(days=1),
            end_time=start + timedelta(days=1, hours=1),
            status="confirmed",
        ),
        BookingRecord(
            id="bk-3",
            service_id="svc-1",
            staff_id="staff-1",
            customer_id="cust-1",
            start_time=start + timedelta(days=2),
            end_time=start + timedelta(days=2, hours=1),
            status="confirmed",
        ),
    ]
    repo.get_services_by_ids.return_value = {
        "svc-1": ServiceRecord(id="svc-1", name="Haircut", duration_minutes=60),
        "svc-2": ServiceRecord(id="svc-2", name="Color", duration_minutes=90),
    }
    action = BookingAction(repo)
    summary = action.execute(
        ActionEnum.FIND_CANCELABLE_BOOKING,
        _context(),
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert summary.result_summary is not None
    bookings = summary.result_summary["bookings"]
    assert [b["service"] for b in bookings] == ["Haircut", "Color", "Haircut"]
    repo.get_services_by_ids.assert_called_once_with(
        "tenant-1",
        ["svc-1", "svc-2"],
    )
    repo.get_service_by_id.assert_not_called()


def test_cancel_booking_by_id_unit():
    repo = _stub_repo()
    repo.cancel_booking.return_value = BookingRecord(
        id="bk-1",
        service_id="svc-1",
        staff_id="staff-1",
        customer_id="cust-1",
        start_time=datetime.now(),
        end_time=datetime.now(),
        status="cancelled",
    )
    action = BookingAction(repo)
    ctx = _context()
    ctx.state.pending_cancel_booking_id = "bk-1"
    summary = action.execute(
        ActionEnum.CANCEL_BOOKING,
        ctx,
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    repo.cancel_booking.assert_called_once()


def test_lookup_service_price_consultation_unit():
    repo = _stub_repo()
    repo.find_service_by_name.return_value = ServiceRecord(
        id="svc-2",
        name="Balayage",
        duration_minutes=90,
        price_min=None,
        price_max=None,
        price_unit="consultation_required",
        requires_consultation=True,
    )
    action = BookingAction(repo)
    ctx = _context()
    ctx.state.booking.service = "Balayage"
    summary = action.execute(
        ActionEnum.LOOKUP_SERVICE_PRICE,
        ctx,
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert summary.result_summary["service"] == "Balayage"
    assert "consultation" in summary.result_summary["price_text"].lower()
    # Slot duration is still available independent of consultation pricing.
    assert summary.result_summary["duration_minutes"] == "90"


def test_resolve_tzinfo_utc_aliases_unit():
    for name in ("UTC", "Etc/UTC", "Z", "  UTC  "):
        assert BookingAction._resolve_tzinfo(name) is timezone.utc


def test_resolve_tzinfo_named_zone_unit():
    assert BookingAction._resolve_tzinfo("Pacific/Kiritimati") == ZoneInfo(
        "Pacific/Kiritimati"
    )


def test_search_slots_accepts_tenant_today_ahead_of_utc(
    monkeypatch: pytest.MonkeyPatch,
):
    """UTC is still Aug 7; Kiritimati (UTC+14) is already Aug 8."""
    assert _FROZEN_UTC.astimezone(ZoneInfo("Pacific/Kiritimati")).date() == date(
        2026, 8, 8
    )
    monkeypatch.setattr("app.core.actions.booking.datetime", _FixedDatetime)
    repo = _stub_repo()
    repo.get_tenant_timezone.return_value = "Pacific/Kiritimati"
    repo.find_available_slots.return_value = [
        SlotCandidate(date="2026-08-08", time="10:00", staff="Alex"),
    ]
    action = BookingAction(repo)
    ctx = _context()
    ctx.state.booking.date = "2026-08-08"
    summary = action.execute(
        ActionEnum.SEARCH_SLOTS,
        ctx,
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert summary.result_summary == [
        {"date": "2026-08-08", "time": "10:00", "staff": "Alex"}
    ]
    repo.get_tenant_timezone.assert_called_once_with("tenant-1")


def test_search_slots_accepts_tenant_today_behind_utc(
    monkeypatch: pytest.MonkeyPatch,
):
    """UTC is already Aug 7; Etc/GMT+12 (UTC-12) is still Aug 6."""
    assert _FROZEN_UTC.astimezone(ZoneInfo("Etc/GMT+12")).date() == date(2026, 8, 6)
    monkeypatch.setattr("app.core.actions.booking.datetime", _FixedDatetime)
    repo = _stub_repo()
    repo.get_tenant_timezone.return_value = "Etc/GMT+12"
    repo.find_available_slots.return_value = [
        SlotCandidate(date="2026-08-06", time="10:00", staff="Alex"),
    ]
    action = BookingAction(repo)
    ctx = _context()
    ctx.state.booking.date = "2026-08-06"
    summary = action.execute(
        ActionEnum.SEARCH_SLOTS,
        ctx,
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert summary.result_summary == [
        {"date": "2026-08-06", "time": "10:00", "staff": "Alex"}
    ]
    repo.get_tenant_timezone.assert_called_once_with("tenant-1")


def test_search_slots_rejects_past_date_in_tenant_timezone(
    monkeypatch: pytest.MonkeyPatch,
):
    """UTC today (Aug 7) is already yesterday in Pacific/Kiritimati."""
    monkeypatch.setattr("app.core.actions.booking.datetime", _FixedDatetime)
    repo = _stub_repo()
    repo.get_tenant_timezone.return_value = "Pacific/Kiritimati"
    action = BookingAction(repo)
    ctx = _context()
    ctx.state.booking.date = "2026-08-07"
    summary = action.execute(
        ActionEnum.SEARCH_SLOTS,
        ctx,
        {},
        time.perf_counter(),
    )
    assert summary.success is False
    assert summary.error_code == ActionErrorCode.VALIDATION_FAILED
    assert summary.invalid_field == "date"
    assert summary.error == "Date is in the past"
    repo.get_tenant_timezone.assert_called_once_with("tenant-1")
    repo.find_available_slots.assert_not_called()


def test_create_booking_rejects_past_date_in_tenant_timezone(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr("app.core.actions.booking.datetime", _FixedDatetime)
    repo = _stub_repo()
    repo.get_tenant_timezone.return_value = "Etc/GMT+12"
    action = BookingAction(repo)
    ctx = _context()
    # Tenant local "today" is Aug 6; Aug 5 is past in that zone.
    ctx.state.booking.date = "2026-08-05"
    summary = action.execute(
        ActionEnum.CREATE_BOOKING,
        ctx,
        {},
        time.perf_counter(),
    )
    assert summary.success is False
    assert summary.error_code == ActionErrorCode.VALIDATION_FAILED
    assert summary.invalid_field == "date"
    assert summary.error == "Date is in the past"
    repo.get_tenant_timezone.assert_called_once_with("tenant-1")
    repo.create_booking.assert_not_called()


def test_create_booking_accepts_tenant_today_behind_utc(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr("app.core.actions.booking.datetime", _FixedDatetime)
    repo = _stub_repo()
    repo.get_tenant_timezone.return_value = "Etc/GMT+12"
    repo.create_booking.return_value = BookingRecord(
        id="b1",
        service_id="svc-1",
        staff_id="staff-1",
        customer_id="cust-1",
        start_time=MagicMock(),
        end_time=MagicMock(),
        status="confirmed",
    )
    action = BookingAction(repo)
    ctx = _context()
    ctx.state.booking.date = "2026-08-06"
    summary = action.execute(
        ActionEnum.CREATE_BOOKING,
        ctx,
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert summary.result_summary["booking_id"] == "b1"
    repo.get_tenant_timezone.assert_called_once_with("tenant-1")
    repo.create_booking.assert_called_once()