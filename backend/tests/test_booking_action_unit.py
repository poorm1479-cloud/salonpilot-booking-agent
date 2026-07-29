"""Unit tests for BookingAction with a stub repository (no Supabase)."""

import time
from datetime import date, datetime, timedelta
from typing import Any
from unittest.mock import MagicMock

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
    repo.find_service_by_name.return_value = ServiceRecord(
        id="svc-1",
        name="Haircut",
        duration_minutes=60,
    )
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
    repo.create_booking.assert_called_once()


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
