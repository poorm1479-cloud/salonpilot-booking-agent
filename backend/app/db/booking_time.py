"""Convert booking date/time strings in a tenant timezone to UTC-aware datetimes."""

import logging
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

logger = logging.getLogger(__name__)


def _timezone(tz_name: str) -> timezone | ZoneInfo:
    normalized = tz_name.strip()
    if normalized in {"UTC", "Etc/UTC", "Z"}:
        return timezone.utc
    return ZoneInfo(normalized)


def local_date_time_to_utc_start(
    booking_date: str,
    booking_time: str,
    timezone_name: str,
) -> datetime:
    tz = _timezone(timezone_name)
    local_start = datetime.strptime(
        f"{booking_date.strip()} {booking_time.strip()}",
        "%Y-%m-%d %H:%M",
    ).replace(tzinfo=tz)
    return local_start.astimezone(timezone.utc)


def booking_window_to_utc(
    booking_date: str,
    booking_time: str,
    duration_minutes: int,
    timezone_name: str,
) -> tuple[datetime, datetime]:
    # TEMPORARY debug logging: timezone conversion for booking window
    logger.warning(
        "[DEBUG booking pipeline] booking_window_to_utc input: "
        "local_date=%r local_time=%r timezone_name=%r duration_minutes=%s",
        booking_date,
        booking_time,
        timezone_name,
        duration_minutes,
    )
    start_utc = local_date_time_to_utc_start(booking_date, booking_time, timezone_name)
    end_utc = start_utc + timedelta(minutes=duration_minutes)
    logger.warning(
        "[DEBUG booking pipeline] booking_window_to_utc output: "
        "start_time_utc=%s end_time_utc=%s",
        start_utc.isoformat(),
        end_utc.isoformat(),
    )
    return start_utc, end_utc


def local_day_bounds_utc(target_date: date, timezone_name: str) -> tuple[datetime, datetime]:
    tz = _timezone(timezone_name)
    day_start_local = datetime.combine(target_date, time.min, tzinfo=tz)
    day_end_local = day_start_local + timedelta(days=1)
    return (
        day_start_local.astimezone(timezone.utc),
        day_end_local.astimezone(timezone.utc),
    )
