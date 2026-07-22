# TODO: date normalization relies on a minimal _DATE_ALIASES map (e.g. only "tomorrow");
#       replace with a generalized date parser similar to normalize_time().
# TODO: service normalization relies on a minimal _SERVICE_ALIASES map (e.g. "haircut"/"cut");
#       replace with broader alias / fuzzy matching or catalog-driven resolution.

import logging
import re
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.schemas.nlu import EntityResult, EntityValue

logger = logging.getLogger(__name__)

_SERVICE_ALIASES: dict[str, str] = {
    "haircut": "haircut",
    "cut": "haircut",
}

_WEEKDAY_NAMES: dict[str, int] = {
    "monday": 0,
    "tuesday": 1,
    "wednesday": 2,
    "thursday": 3,
    "friday": 4,
    "saturday": 5,
    "sunday": 6,
}

_TIME_WITH_MINUTES = re.compile(
    r"^(?P<hour>\d{1,2}):(?P<minute>\d{2})\s*(?P<ampm>[ap]\.?m\.?)?$",
    re.IGNORECASE,
)
_TIME_HOUR_ONLY = re.compile(
    r"^(?P<hour>\d{1,2})\s*(?P<ampm>[ap]\.?m\.?)$",
    re.IGNORECASE,
)


def _normalize_ampm_hour(hour: int, ampm: str) -> int | None:
    token = ampm.lower().replace(".", "")
    if token not in ("am", "pm"):
        return None
    if hour < 1 or hour > 12:
        return None
    if token == "am":
        return 0 if hour == 12 else hour
    return 12 if hour == 12 else hour + 12


def normalize_time(raw_text: str) -> str | None:
    """Parse common time strings into 24-hour ``%H:%M`` format, or return None."""
    if not raw_text or not raw_text.strip():
        return None
    text = raw_text.strip()

    match = _TIME_WITH_MINUTES.match(text)
    if match:
        hour = int(match.group("hour"))
        minute = int(match.group("minute"))
        if minute > 59:
            return None
        ampm = match.group("ampm")
        if ampm:
            converted = _normalize_ampm_hour(hour, ampm)
            if converted is None:
                return None
            hour = converted
        elif hour > 23:
            return None
        return f"{hour:02d}:{minute:02d}"

    match = _TIME_HOUR_ONLY.match(text)
    if match:
        hour = int(match.group("hour"))
        converted = _normalize_ampm_hour(hour, match.group("ampm"))
        if converted is None:
            return None
        return f"{converted:02d}:00"

    return None


def normalize_date(
    raw_text: str,
    today: date | None = None,
    tenant_timezone: str | None = None,
) -> str | None:
    """Resolve relative date phrases to ISO ``YYYY-MM-DD``, or None if unrecognized."""
    if not raw_text or not raw_text.strip():
        return None
    text = raw_text.strip()
    tz_name = tenant_timezone or "UTC"
    if today is None:
        today = datetime.now(ZoneInfo(tz_name)).date()

    key = text.lower()
    if key == "today":
        return today.isoformat()
    if key == "tomorrow":
        return (today + timedelta(days=1)).isoformat()

    weekday = _WEEKDAY_NAMES.get(key)
    if weekday is not None:
        days_ahead = (weekday - today.weekday()) % 7
        return (today + timedelta(days=days_ahead)).isoformat()

    try:
        return date.fromisoformat(text).isoformat()
    except ValueError:
        return None


class EntityNormalizer:
    """Normalizes raw entity strings without database lookups."""

    def normalize(
        self,
        entity_result: EntityResult,
        confidence: float,
        tenant_timezone: str | None = None,
    ) -> dict[str, EntityValue]:
        normalized: dict[str, EntityValue] = {}

        for name, raw_text in entity_result.entities.items():
            resolved = self._resolve(name, raw_text, tenant_timezone=tenant_timezone)
            normalized[name] = EntityValue(
                raw_text=raw_text,
                resolved=resolved,
                confidence=confidence,
            )

        return normalized

    def _resolve(
        self,
        entity_name: str,
        raw_text: str,
        *,
        tenant_timezone: str | None = None,
    ) -> str | None:
        if entity_name == "service":
            return _SERVICE_ALIASES.get(raw_text.lower(), raw_text)
        if entity_name == "date":
            parsed = normalize_date(raw_text, tenant_timezone=tenant_timezone)
            return parsed if parsed is not None else raw_text
        if entity_name == "time":
            parsed = normalize_time(raw_text)
            normalized_time = parsed if parsed is not None else raw_text
            # TEMPORARY debug logging: NLU time entity normalization pipeline
            logger.warning(
                "[DEBUG booking pipeline] EntityNormalizer time: raw=%r normalized=%r "
                "(parse_ok=%s)",
                raw_text,
                normalized_time,
                parsed is not None,
            )
            return normalized_time
        return raw_text
