"""Ensure slot search and booking validation share one business-hours source."""

from datetime import time

from app.core import business_hours
from app.core.actions import booking as booking_action_module
from app.db import booking_repository


def test_booking_repository_reexports_shared_business_hours():
    assert booking_repository.BUSINESS_OPEN is business_hours.BUSINESS_OPEN
    assert booking_repository.BUSINESS_CLOSE is business_hours.BUSINESS_CLOSE


def test_hour_constants_align_with_time_objects():
    assert business_hours.BUSINESS_OPEN == time(business_hours.OPEN_HOUR, 0)
    assert business_hours.BUSINESS_CLOSE == time(business_hours.CLOSE_HOUR, 0)


def test_booking_action_validates_using_same_module_constants():
    assert booking_action_module.OPEN_HOUR is business_hours.OPEN_HOUR
    assert booking_action_module.CLOSE_HOUR is business_hours.CLOSE_HOUR
