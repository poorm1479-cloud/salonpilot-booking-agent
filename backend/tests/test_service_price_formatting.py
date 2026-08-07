"""Unit tests for format_service_price."""

from app.db.booking_repository import ServiceRecord
from app.services.service_price_formatting import format_service_price


def _service(**overrides: object) -> ServiceRecord:
    payload = {
        "id": "svc-1",
        "name": "Balayage",
        "duration_minutes": 90,
        "price": None,
        "price_min": None,
        "price_max": None,
        "price_unit": None,
        "requires_consultation": False,
    }
    payload.update(overrides)
    return ServiceRecord(**payload)  # type: ignore[arg-type]


def test_format_consultation_with_starting_price():
    text = format_service_price(
        _service(
            price_min=150,
            price_unit="starting_at",
            requires_consultation=True,
        )
    )
    assert text == (
        "starting at $150, with final pricing confirmed during your consultation"
    )


def test_format_consultation_without_price():
    text = format_service_price(
        _service(
            price_unit="consultation_required",
            requires_consultation=True,
        )
    )
    assert text == "priced after a consultation, since it depends on your hair"


def test_format_fixed_price_unit():
    text = format_service_price(
        _service(price_min=45, price_max=45, price_unit="fixed")
    )
    assert text == "$45"


def test_format_starting_at_price_unit():
    text = format_service_price(
        _service(price_min=80, price_unit="starting_at")
    )
    assert text == "starting at $80"


def test_format_range_price_unit():
    text = format_service_price(
        _service(price_min=40, price_max=60, price_unit="range")
    )
    assert text == "between $40 and $60"


def test_format_missing_price_information():
    text = format_service_price(_service())
    assert text == (
        "pricing isn't listed yet — I can have someone follow up with details"
    )


def test_format_equal_min_max_treated_as_fixed():
    text = format_service_price(_service(price_min=55, price_max=55))
    assert text == "$55"


def test_format_ignores_deprecated_price_column():
    text = format_service_price(_service(price=999))
    assert text == (
        "pricing isn't listed yet — I can have someone follow up with details"
    )
