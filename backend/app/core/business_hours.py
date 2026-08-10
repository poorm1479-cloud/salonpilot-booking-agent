from datetime import date, datetime, time

OPEN_HOUR: int = 9
CLOSE_HOUR: int = 18
BUSINESS_OPEN: time = time(OPEN_HOUR, 0)
BUSINESS_CLOSE: time = time(CLOSE_HOUR, 0)

_WEEKDAY_KEYS: tuple[str, ...] = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")


def resolve_day_hours(
    business_hours: dict | None,
    target_date: date,
) -> tuple[time, time] | None:
    """Resolve open/close for ``target_date`` from a tenant's business_hours JSONB.

    Returns:
        (open, close) times for an open day.
        None when the weekday key is present but null (closed that day).
        Global BUSINESS_OPEN/BUSINESS_CLOSE when business_hours is None or the
        weekday key is missing entirely (not configured → fallback).
    """
    weekday_key = _WEEKDAY_KEYS[target_date.weekday()]
    if business_hours is None or weekday_key not in business_hours:
        return (BUSINESS_OPEN, BUSINESS_CLOSE)

    day_entry = business_hours[weekday_key]
    if day_entry is None:
        return None

    if not isinstance(day_entry, dict):
        raise ValueError(
            f"Malformed business_hours for {weekday_key}: expected object or null"
        )

    try:
        open_raw = day_entry["open"]
        close_raw = day_entry["close"]
    except KeyError as exc:
        raise ValueError(
            f"Malformed business_hours for {weekday_key}: missing open/close"
        ) from exc

    open_time = _parse_hhmm(open_raw, weekday_key, "open")
    close_time = _parse_hhmm(close_raw, weekday_key, "close")
    if close_time <= open_time:
        raise ValueError(
            f"Malformed business_hours for {weekday_key}: close must be after open"
        )
    return (open_time, close_time)


def _parse_hhmm(value: object, weekday_key: str, field: str) -> time:
    if not isinstance(value, str):
        raise ValueError(
            f"Malformed business_hours for {weekday_key}: {field} must be HH:MM string"
        )
    try:
        return datetime.strptime(value, "%H:%M").time()
    except ValueError as exc:
        raise ValueError(
            f"Malformed business_hours for {weekday_key}: invalid {field} {value!r}"
        ) from exc
