"""Integration tests for BookingAction wired to Supabase."""

import time

import pytest

from tests.conftest import integration

from app.core.actions.booking import BookingAction
from app.core.session_manager.context import SessionContext
from app.db.booking_repository import BookingRepository
from app.schemas.action import ActionErrorCode
from app.schemas.enums.action import ActionEnum
from app.schemas.enums.stage import StageEnum
from app.schemas.state import BookingState, CustomerState, StateSnapshot


pytestmark = integration


@pytest.fixture
def booking_action(supabase_client) -> BookingAction:
    return BookingAction(BookingRepository(supabase_client))


def _context(
    booking_tenant: dict,
    *,
    service: str | None = None,
    booking_date: str | None = None,
    booking_time: str = "10:00",
    phone: str | None = "+15550004444",
    phone_confirmed: bool = True,
) -> SessionContext:
    return SessionContext(
        session_id="test-session",
        tenant_id=booking_tenant["tenant_id"],
        turn_index=0,
        state=StateSnapshot(
            stage=StageEnum.CONFIRMING,
            booking=BookingState(
                service=service or booking_tenant["service_name"],
                date=booking_date or booking_tenant["future_date"],
                time=booking_time,
            ),
            customer=CustomerState(
                phone=phone,
                phone_confirmed=phone_confirmed,
                name="Action Test",
            ),
            offered_slots=[],
            selected_slot_id="slot-1",
        ),
    )


def test_search_slots_success(booking_action: BookingAction, booking_tenant: dict):
    summary = booking_action.execute(
        ActionEnum.SEARCH_SLOTS,
        _context(booking_tenant),
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert isinstance(summary.result_summary, list)
    assert len(summary.result_summary) > 0


def test_search_slots_service_not_found(booking_action: BookingAction, booking_tenant: dict):
    ctx = _context(booking_tenant, service="Unknown Service XYZ")
    summary = booking_action.execute(
        ActionEnum.SEARCH_SLOTS,
        ctx,
        {},
        time.perf_counter(),
    )
    assert summary.success is False
    assert summary.error_code == ActionErrorCode.VALIDATION_FAILED
    assert summary.invalid_field == "service"


def test_create_booking_success(booking_action: BookingAction, booking_tenant: dict):
    summary = booking_action.execute(
        ActionEnum.CREATE_BOOKING,
        _context(booking_tenant, booking_time="12:00"),
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert summary.result_summary["customer_id"]
    assert summary.result_summary["booking_id"]


def test_create_booking_slot_conflict(booking_action: BookingAction, booking_tenant: dict):
    ctx = _context(booking_tenant, booking_time="13:00")
    first = booking_action.execute(
        ActionEnum.CREATE_BOOKING,
        ctx,
        {},
        time.perf_counter(),
    )
    assert first.success is True

    second = booking_action.execute(
        ActionEnum.CREATE_BOOKING,
        ctx,
        {},
        time.perf_counter(),
    )
    assert second.success is False
    assert second.error_code == ActionErrorCode.SLOT_CONFLICT


def test_cancel_booking_success(
    booking_action: BookingAction,
    booking_tenant: dict,
    supabase_client,
):
    create_summary = booking_action.execute(
        ActionEnum.CREATE_BOOKING,
        _context(booking_tenant, booking_time="14:00", phone="+15550005555"),
        {},
        time.perf_counter(),
    )
    assert create_summary.success is True

    cancel_ctx = _context(
        booking_tenant,
        booking_time="14:00",
        phone="+15550005555",
    )
    find_summary = booking_action.execute(
        ActionEnum.FIND_CANCELABLE_BOOKING,
        cancel_ctx,
        {},
        time.perf_counter(),
    )
    assert find_summary.success is True
    bookings = find_summary.result_summary["bookings"]
    assert len(bookings) == 1
    cancel_ctx.state.pending_cancel_booking_id = bookings[0]["booking_id"]
    cancel_summary = booking_action.execute(
        ActionEnum.CANCEL_BOOKING,
        cancel_ctx,
        {},
        time.perf_counter(),
    )
    assert cancel_summary.success is True
    assert cancel_summary.result_summary["status"] == "cancelled"


def test_cancel_booking_no_matching_booking(
    booking_action: BookingAction,
    booking_tenant: dict,
    repository: BookingRepository,
):
    tenant_id = booking_tenant["tenant_id"]
    repository.get_or_create_customer(tenant_id, "+15550006666", "No Booking")
    summary = booking_action.execute(
        ActionEnum.FIND_CANCELABLE_BOOKING,
        _context(booking_tenant, phone="+15550006666"),
        {},
        time.perf_counter(),
    )
    assert summary.success is True
    assert summary.result_summary["bookings"] == []


def test_cancel_booking_customer_not_found(booking_action: BookingAction, booking_tenant: dict):
    summary = booking_action.execute(
        ActionEnum.FIND_CANCELABLE_BOOKING,
        _context(booking_tenant, phone="+15559999999"),
        {},
        time.perf_counter(),
    )
    assert summary.success is False
    assert summary.error_code == ActionErrorCode.VALIDATION_FAILED
    assert summary.invalid_field == "phone"
