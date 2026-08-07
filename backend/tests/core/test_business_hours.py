"""Unit tests for resolve_day_hours and shared business-hours constants."""

from datetime import date, time

import pytest

from app.core import business_hours
from app.core.actions import booking as booking_action_module
from app.core.business_hours import (
    BUSINESS_CLOSE,
    BUSINESS_OPEN,
    resolve_day_hours,
)


def test_hour_constants_align_with_time_objects():
    assert business_hours.BUSINESS_OPEN == time(business_hours.OPEN_HOUR, 0)
    assert business_hours.BUSINESS_CLOSE == time(business_hours.CLOSE_HOUR, 0)


def test_booking_action_validates_using_same_module_constants():
    assert booking_action_module.OPEN_HOUR is business_hours.OPEN_HOUR
    assert booking_action_module.CLOSE_HOUR is business_hours.CLOSE_HOUR


def test_resolve_day_hours_none_falls_back_to_global():
    # Wednesday 2026-08-05
    assert resolve_day_hours(None, date(2026, 8, 5)) == (BUSINESS_OPEN, BUSINESS_CLOSE)


def test_resolve_day_hours_missing_key_falls_back_to_global():
    hours = {"mon": {"open": "10:00", "close": "16:00"}}
    # Wednesday — key absent entirely
    assert resolve_day_hours(hours, date(2026, 8, 5)) == (BUSINESS_OPEN, BUSINESS_CLOSE)


def test_resolve_day_hours_parses_configured_day():
    hours = {"wed": {"open": "10:00", "close": "16:00"}}
    assert resolve_day_hours(hours, date(2026, 8, 5)) == (time(10, 0), time(16, 0))


def test_resolve_day_hours_null_day_means_closed():
    hours = {"wed": None}
    assert resolve_day_hours(hours, date(2026, 8, 5)) is None


def test_resolve_day_hours_malformed_raises():
    with pytest.raises(ValueError):
        resolve_day_hours({"wed": {"open": "10:00", "close": "09:00"}}, date(2026, 8, 5))
    with pytest.raises(ValueError):
        resolve_day_hours({"wed": {"open": "bad", "close": "18:00"}}, date(2026, 8, 5))
    with pytest.raises(ValueError):
        resolve_day_hours({"wed": {"open": "09:00"}}, date(2026, 8, 5))
