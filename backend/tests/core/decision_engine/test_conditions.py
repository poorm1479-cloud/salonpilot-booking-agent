"""Unit tests for decision engine conditions."""

from app.core.decision_engine.conditions import (
    is_valid_phone_format,
    merge_customer,
)
from app.schemas.enums.intent import IntentEnum
from app.schemas.nlu import EntityValue, NluResult
from app.schemas.state import CustomerState


def test_is_valid_phone_format_accepts_common_formats():
    assert is_valid_phone_format("010-1234-5678")
    assert is_valid_phone_format("+1 555 123 4567")
    assert is_valid_phone_format("(555) 010-1234")


def test_is_valid_phone_format_rejects_invalid():
    assert not is_valid_phone_format("abc")
    assert not is_valid_phone_format("123")
    assert not is_valid_phone_format("12-34")


def test_merge_customer_skips_invalid_phone_and_sets_flag():
    customer = CustomerState(phone="555-0100")
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={
            "phone": EntityValue(raw_text="abc", resolved="abc", confidence=1.0),
        },
    )
    merged = merge_customer(customer, nlu)

    assert merged.phone == "555-0100"
    assert merged.phone_format_invalid is True


def test_merge_customer_applies_valid_phone():
    customer = CustomerState()
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={
            "phone": EntityValue(
                raw_text="010-1234-5678",
                resolved="010-1234-5678",
                confidence=1.0,
            ),
        },
    )
    merged = merge_customer(customer, nlu)

    assert merged.phone == "010-1234-5678"
    assert merged.phone_format_invalid is False


def test_merge_customer_applies_customer_name_entity():
    customer = CustomerState()
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={
            "customer_name": EntityValue(
                raw_text="Jane Doe",
                resolved="Jane Doe",
                confidence=1.0,
            ),
        },
    )
    merged = merge_customer(customer, nlu)

    assert merged.name == "Jane Doe"
