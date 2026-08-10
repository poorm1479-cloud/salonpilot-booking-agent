"""Unit tests for decision engine conditions."""

from app.core.decision_engine.conditions import (
    _ordinal_index,
    is_awaiting_booking_confirmation,
    is_awaiting_service_selection,
    is_valid_phone_format,
    merge_customer,
    resolve_offered_service_selection,
)
from app.schemas.enums.intent import IntentEnum
from app.schemas.enums.stage import StageEnum
from app.schemas.nlu import EntityValue, NluResult
from app.schemas.state import BookingState, CustomerState, StateSnapshot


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


def _offered_services() -> list[dict[str, str]]:
    return [
        {"id": "1", "name": "Men's Haircut", "price_text": "$30"},
        {"id": "2", "name": "Women's Haircut", "price_text": "$60"},
    ]


def test_is_awaiting_service_selection():
    empty = StateSnapshot(
        stage=StageEnum.OFFERING_SERVICES,
        booking=BookingState(service="haircut"),
        customer=CustomerState(),
        offered_slots=[],
        offered_services=[],
    )
    awaiting = empty.model_copy(update={"offered_services": _offered_services()})
    assert is_awaiting_service_selection(empty) is False
    assert is_awaiting_service_selection(awaiting) is True


def test_resolve_offered_service_selection_by_ordinal():
    nlu = NluResult(intent=IntentEnum.BOOK_APPOINTMENT, confidence=1.0, entities={})
    selected = resolve_offered_service_selection(
        _offered_services(),
        nlu,
        user_text="the second one",
    )
    assert selected is not None
    assert selected["name"] == "Women's Haircut"


def test_ordinal_index_trailing_punctuation():
    """ASR often appends trailing punctuation; ordinal matching must still work."""
    assert _ordinal_index("3.") == 2
    assert _ordinal_index("three.") == 2
    assert _ordinal_index("2,") == 1
    assert _ordinal_index("1!") == 0
    assert _ordinal_index("2nd.") == 1


def test_ordinal_index_clean_inputs_unchanged():
    assert _ordinal_index("3") == 2
    assert _ordinal_index("three") == 2
    assert _ordinal_index("second one") == 1
    assert _ordinal_index("the first") == 0
    assert _ordinal_index("1st") == 0


def test_ordinal_index_rejects_embedded_digits():
    """Leading boundary stays strict — digits glued to letters should not match."""
    assert _ordinal_index("no3") is None
    assert _ordinal_index("option3") is None


def test_resolve_offered_service_selection_by_name():
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={
            "service": EntityValue(
                raw_text="men's",
                resolved="men's",
                confidence=1.0,
            ),
        },
    )
    selected = resolve_offered_service_selection(_offered_services(), nlu)
    assert selected is not None
    assert selected["name"] == "Men's Haircut"


def test_resolve_offered_service_selection_no_match():
    nlu = NluResult(intent=IntentEnum.BOOK_APPOINTMENT, confidence=1.0, entities={})
    assert (
        resolve_offered_service_selection(
            _offered_services(),
            nlu,
            user_text="color",
        )
        is None
    )


def test_resolve_offered_service_utterance_fallback_when_entity_unrelated():
    """NLU service entity that matches no offered name still falls back to utterance."""
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={
            "service": EntityValue(
                raw_text="color treatment",
                resolved="color treatment",
                confidence=1.0,
            ),
        },
    )
    selected = resolve_offered_service_selection(
        _offered_services(),
        nlu,
        user_text="Men's Haircut please",
    )
    assert selected is not None
    assert selected["name"] == "Men's Haircut"


def test_resolve_offered_service_ambiguous_entity_then_ordinal_utterance():
    """Ambiguous entity needle continues to utterance (ordinal wins)."""
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={
            "service": EntityValue(
                raw_text="haircut",
                resolved="haircut",
                confidence=1.0,
            ),
        },
    )
    selected = resolve_offered_service_selection(
        _offered_services(),
        nlu,
        user_text="First.",
    )
    assert selected is not None
    assert selected["name"] == "Men's Haircut"


def test_is_awaiting_booking_confirmation():
    waiting = StateSnapshot(
        stage=StageEnum.CONFIRM_BOOKING,
        booking=BookingState(),
        customer=CustomerState(),
        offered_slots=[],
    )
    not_waiting = StateSnapshot(
        stage=StageEnum.CONFIRMING,
        booking=BookingState(),
        customer=CustomerState(),
        offered_slots=[],
    )
    assert is_awaiting_booking_confirmation(waiting) is True
    assert is_awaiting_booking_confirmation(not_waiting) is False
