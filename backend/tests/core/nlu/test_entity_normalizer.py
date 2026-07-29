import pytest

from datetime import date, datetime
from unittest.mock import patch
from zoneinfo import ZoneInfo

from app.core.nlu.entity.normalizer import EntityNormalizer, normalize_date, normalize_time
from app.schemas.nlu import EntityResult


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("4pm", "16:00"),
        ("4 pm", "16:00"),
        ("4PM", "16:00"),
        ("4 PM", "16:00"),
        ("4:30pm", "16:30"),
        ("4:30 pm", "16:30"),
        ("4:30 PM", "16:30"),
        ("16:00", "16:00"),
        ("16:30", "16:30"),
        ("9am", "09:00"),
        ("9:00am", "09:00"),
        ("09:00", "09:00"),
    ],
)
def test_normalize_time_success(raw: str, expected: str) -> None:
    assert normalize_time(raw) == expected


@pytest.mark.parametrize(
    "raw",
    [
        "late evening",
        "earliest time",
        "not a time",
        "25:00",
        "13:00pm",
    ],
)
def test_normalize_time_failure(raw: str) -> None:
    assert normalize_time(raw) is None


def test_entity_normalizer_time_uses_parser() -> None:
    normalizer = EntityNormalizer()
    result = normalizer.normalize(
        EntityResult(entities={"time": "4PM"}),
        confidence=0.9,
    )
    assert result["time"].resolved == "16:00"
    assert result["time"].raw_text == "4PM"


def test_entity_normalizer_time_keeps_raw_on_parse_failure() -> None:
    normalizer = EntityNormalizer()
    raw = "late evening"
    result = normalizer.normalize(
        EntityResult(entities={"time": raw}),
        confidence=0.9,
    )
    assert result["time"].resolved == raw


def test_normalize_date_tomorrow_with_injected_today_la() -> None:
    la_today = date(2026, 8, 2)
    assert (
        normalize_date(
            "tomorrow",
            today=la_today,
            tenant_timezone="America/Los_Angeles",
        )
        == "2026-08-03"
    )


def test_normalize_date_tomorrow_uses_tenant_timezone_when_today_omitted() -> None:
    """UTC is already Aug 3 morning while Los Angeles is still Aug 2 evening."""
    utc_instant = datetime(2026, 8, 3, 6, 30, tzinfo=ZoneInfo("UTC"))

    class _FixedDatetime:
        @classmethod
        def now(cls, tz: ZoneInfo | None = None) -> datetime:
            if tz is None:
                return utc_instant
            return utc_instant.astimezone(tz)

    with patch("app.core.nlu.entity.normalizer.datetime", _FixedDatetime):
        assert (
            normalize_date("tomorrow", tenant_timezone="America/Los_Angeles")
            == "2026-08-03"
        )


def test_normalize_date_falls_back_to_utc_when_tenant_timezone_missing() -> None:
    utc_instant = datetime(2026, 8, 3, 6, 30, tzinfo=ZoneInfo("UTC"))

    class _FixedDatetime:
        @classmethod
        def now(cls, tz: ZoneInfo | None = None) -> datetime:
            if tz is None:
                return utc_instant
            return utc_instant.astimezone(tz)

    with patch("app.core.nlu.entity.normalizer.datetime", _FixedDatetime):
        assert normalize_date("tomorrow", tenant_timezone=None) == "2026-08-04"


def test_entity_normalizer_date_resolves_tomorrow_with_tenant_timezone() -> None:
    utc_instant = datetime(2026, 8, 3, 6, 30, tzinfo=ZoneInfo("UTC"))

    class _FixedDatetime:
        @classmethod
        def now(cls, tz: ZoneInfo | None = None) -> datetime:
            if tz is None:
                return utc_instant
            return utc_instant.astimezone(tz)

    normalizer = EntityNormalizer()
    with patch("app.core.nlu.entity.normalizer.datetime", _FixedDatetime):
        result = normalizer.normalize(
            EntityResult(entities={"date": "tomorrow"}),
            confidence=0.9,
            tenant_timezone="America/Los_Angeles",
        )
    assert result["date"].resolved == "2026-08-03"
