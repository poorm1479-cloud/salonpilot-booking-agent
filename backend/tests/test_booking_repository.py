"""Integration tests for BookingRepository against Supabase."""

from datetime import date, timedelta

import pytest

from tests.conftest import integration

from app.core.business_hours import BUSINESS_CLOSE, BUSINESS_OPEN
from app.db.booking_repository import BookingRepository, SlotConflictError
from app.db.booking_time import booking_window_to_utc

pytestmark = integration


def test_find_service_by_name_match(repository: BookingRepository, booking_tenant: dict):
    found = repository.find_service_by_name(
        booking_tenant["tenant_id"],
        booking_tenant["service_name"],
    )
    assert found is not None
    assert found.id == booking_tenant["service_id"]
    assert found.duration_minutes == 60


def test_find_service_by_name_not_found(repository: BookingRepository, booking_tenant: dict):
    found = repository.find_service_by_name(
        booking_tenant["tenant_id"],
        "Service That Does Not Exist",
    )
    assert found is None


def test_find_available_slots_returns_candidates(
    repository: BookingRepository,
    booking_tenant: dict,
):
    staff = repository.get_default_staff(booking_tenant["tenant_id"])
    assert staff is not None
    tz = repository.get_tenant_timezone(booking_tenant["tenant_id"])
    target = date.fromisoformat(booking_tenant["future_date"])
    slots = repository.find_available_slots(
        booking_tenant["tenant_id"],
        staff.id,
        60,
        target,
        staff.name,
        tz,
        (BUSINESS_OPEN, BUSINESS_CLOSE),
    )
    assert slots
    assert all(slot.date == booking_tenant["future_date"] for slot in slots)


def test_create_booking_and_slot_conflict(
    repository: BookingRepository,
    booking_tenant: dict,
):
    tenant_id = booking_tenant["tenant_id"]
    tz = repository.get_tenant_timezone(tenant_id)
    target = booking_tenant["future_date"]
    customer = repository.get_or_create_customer(tenant_id, "+15550001111", "Test User")
    start, end = booking_window_to_utc(target, "10:00", 60, tz)

    first = repository.create_booking(
        tenant_id,
        booking_tenant["service_id"],
        booking_tenant["staff_id"],
        customer.id,
        start,
        end,
    )
    assert first.status == "confirmed"

    with pytest.raises(SlotConflictError):
        repository.create_booking(
            tenant_id,
            booking_tenant["service_id"],
            booking_tenant["staff_id"],
            customer.id,
            start,
            end,
        )


def test_cancel_booking_flow(repository: BookingRepository, booking_tenant: dict):
    tenant_id = booking_tenant["tenant_id"]
    tz = repository.get_tenant_timezone(tenant_id)
    target_date = date.fromisoformat(booking_tenant["future_date"])
    phone = "+15550002222"
    customer = repository.get_or_create_customer(tenant_id, phone, "Cancel Me")
    start, end = booking_window_to_utc(booking_tenant["future_date"], "11:00", 60, tz)
    created = repository.create_booking(
        tenant_id,
        booking_tenant["service_id"],
        booking_tenant["staff_id"],
        customer.id,
        start,
        end,
    )

    found = repository.find_cancelable_booking(
        tenant_id,
        customer.id,
        target_date,
        tz,
    )
    assert found is not None
    assert found.id == created.id

    cancelled = repository.cancel_booking(tenant_id, created.id)
    assert cancelled.status == "cancelled"

    assert (
        repository.find_cancelable_booking(
            tenant_id,
            customer.id,
            target_date,
            tz,
        )
        is None
    )


def test_find_cancelable_booking_none_when_empty(
    repository: BookingRepository,
    booking_tenant: dict,
):
    tenant_id = booking_tenant["tenant_id"]
    tz = repository.get_tenant_timezone(tenant_id)
    customer = repository.get_or_create_customer(tenant_id, "+15550003333", None)
    target_date = date.fromisoformat(booking_tenant["future_date"]) + timedelta(days=30)
    assert (
        repository.find_cancelable_booking(
            tenant_id,
            customer.id,
            target_date,
            tz,
        )
        is None
    )
