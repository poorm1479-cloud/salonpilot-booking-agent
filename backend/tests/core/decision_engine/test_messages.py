"""Unit tests for decision-engine failure copy."""

from app.core.decision_engine.messages import (
    message_for_failure,
    offer_services_prompt,
    offer_slots_prompt,
    recommend_slots_prompt,
    reselect_service_prompt,
)
from app.schemas.action import ActionErrorCode
from app.schemas.enums.action import ActionEnum


def test_message_for_failure_search_slots_unavailable():
    assert (
        message_for_failure(ActionEnum.SEARCH_SLOTS, ActionErrorCode.UNAVAILABLE)
        == (
            "Looks like we're closed that day — would you like to try "
            "a different date, or should I recommend one?"
        )
    )


def test_message_for_failure_search_slots_fully_booked():
    assert (
        message_for_failure(ActionEnum.SEARCH_SLOTS, ActionErrorCode.FULLY_BOOKED)
        == (
            "That day is fully booked — would you like to try a different date, "
            "or should I recommend one?"
        )
    )


def test_message_for_failure_search_slots_validation_failed_regression():
    assert (
        message_for_failure(ActionEnum.SEARCH_SLOTS, ActionErrorCode.VALIDATION_FAILED)
        == (
            "I couldn't find any open times for that — want to try a different day, "
            "or should I recommend one?"
        )
    )


def test_offer_services_prompt_includes_numbers():
    prompt = offer_services_prompt(
        [
            {"id": "1", "name": "Men's Haircut", "price_text": "$30"},
            {"id": "2", "name": "Women's Haircut", "price_text": "$60"},
        ]
    )
    assert "1) Men's Haircut ($30)" in prompt
    assert "2) Women's Haircut ($60)" in prompt
    assert "Just say the number or the name" in prompt


def test_reselect_service_prompt_includes_numbers():
    prompt = reselect_service_prompt(
        [
            {"id": "1", "name": "Men's Haircut", "price_text": "$30"},
            {"id": "2", "name": "Women's Haircut", "price_text": "$60"},
        ]
    )
    assert "1) Men's Haircut ($30)" in prompt
    assert "Just say the number or the name" in prompt


def test_offer_slots_prompt_lists_numbered_times():
    slots = [
        "2026-08-05_10:00_Alex",
        "2026-08-05_11:00_Alex",
        "2026-08-05_14:00_Alex",
    ]
    prompt = offer_slots_prompt(slots)
    assert "That time isn't available" in prompt
    assert "closest options" in prompt
    assert "1) 2026-08-05 at 10:00 with Alex" in prompt
    assert "2) 2026-08-05 at 11:00 with Alex" in prompt
    assert "3) 2026-08-05 at 14:00 with Alex" in prompt
    assert "number or the time" in prompt
    assert "next openings" not in prompt


def test_recommend_slots_prompt_still_uses_recommendation_wording():
    slots = [
        "2026-08-05_10:00_Alex",
        "2026-08-05_11:00_Alex",
    ]
    prompt = recommend_slots_prompt(slots)
    assert "Here are the next openings I found:" in prompt
    assert "1) 2026-08-05 at 10:00 with Alex" in prompt
    assert "2) 2026-08-05 at 11:00 with Alex" in prompt
    assert "That time isn't available" not in prompt
