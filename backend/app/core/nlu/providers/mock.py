import time
from typing import Any

from app.core.nlu.providers.base import NLUProvider
from app.core.session_manager.context import SessionContext


def _looks_like_pure_greeting(lower: str) -> bool:
    if _looks_like_booking(lower) or "cancel" in lower or "change" in lower:
        return False
    if any(
        kw in lower
        for kw in (
            "price",
            "service",
            "hours",
            "location",
            "human",
            "agent",
            "representative",
            "book",
            "appointment",
        )
    ):
        return False
    stripped = lower.strip().rstrip("!.?,")
    return stripped in (
        "hi",
        "hello",
        "hey",
        "howdy",
        "good morning",
        "good afternoon",
        "good evening",
    )


def _looks_like_booking(lower: str) -> bool:
    if "cancel" in lower:
        return False
    return any(
        phrase in lower
        for phrase in (
            "book",
            "appointment",
            "schedule",
            "haircut",
            "i'd like",
            "i would like",
            "can i get",
        )
    )


class MockNLUProvider(NLUProvider):
    """Deterministic NLU for pipeline tests without external API calls."""

    async def extract(self, text: str, context: SessionContext) -> dict[str, Any]:
        del context  # read-only; mock ignores session for predictable output
        mock_started = time.perf_counter()
        normalized = text.strip()
        lower = normalized.lower()
        entities: dict[str, str] = {}
        intent: str | None = None

        if "haircut" in lower:
            entities["service"] = "haircut"
        if _looks_like_booking(lower):
            intent = "BOOK_APPOINTMENT"
        if "cancel" in lower:
            intent = "CANCEL_APPOINTMENT"
        if "change" in lower:
            intent = "CHANGE_APPOINTMENT"
        if "price" in lower or "how much" in lower:
            intent = "ASK_PRICE"
        if "service" in lower and "?" in normalized:
            intent = "ASK_SERVICE"
        if "hours" in lower or "open" in lower:
            intent = "ASK_HOURS"
        if "location" in lower or "address" in lower or "where" in lower:
            intent = "ASK_LOCATION"
        if "human" in lower or "agent" in lower or "representative" in lower:
            intent = "TRANSFER_HUMAN"
        if intent is None and _looks_like_pure_greeting(lower):
            intent = "GREETING"

        if "tomorrow" in lower:
            entities["date"] = "tomorrow"
        if "3 pm" in lower or "3pm" in lower:
            entities["time"] = "3 pm"
        elif "three pm" in lower:
            entities["time"] = "three pm"

        payload: dict[str, Any] = {
            "entities": entities,
            "confidence": 0.95 if intent is not None else 0.3,
            "intent": intent if intent is not None else "UNKNOWN",
        }
        payload["provider_used"] = "mock"
        payload["provider_timing_ms"] = (time.perf_counter() - mock_started) * 1000.0
        return payload
