"""Unit tests for decision-engine failure copy."""

from app.core.decision_engine.messages import message_for_failure
from app.schemas.action import ActionErrorCode
from app.schemas.enums.action import ActionEnum


def test_message_for_failure_search_slots_unavailable():
    assert (
        message_for_failure(ActionEnum.SEARCH_SLOTS, ActionErrorCode.UNAVAILABLE)
        == "We're closed that day — would you like to try a different date?"
    )


def test_message_for_failure_search_slots_validation_failed_regression():
    assert (
        message_for_failure(ActionEnum.SEARCH_SLOTS, ActionErrorCode.VALIDATION_FAILED)
        == "I couldn't find any open times for that — want to try a different day?"
    )
