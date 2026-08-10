"""Unit tests for BookingRepository.find_available_slots day_hours handling."""

from datetime import date, datetime, time, timezone, tzinfo
from unittest.mock import MagicMock

from app.db.booking_repository import BookingRepository


def _repo_with_empty_bookings() -> BookingRepository:
    client = MagicMock()
    empty = MagicMock()
    empty.data = []
    (
        client.table.return_value.select.return_value.eq.return_value.eq.return_value.in_.return_value.lt.return_value.gt.return_value.execute
    ).return_value = empty
    return BookingRepository(client)


# Fixed UTC instant for past-slot filtering: 2026-08-05 14:00 UTC.
_FROZEN_UTC = datetime(2026, 8, 5, 14, 0, 0, tzinfo=timezone.utc)


class _FixedDatetime(datetime):
    """Stub so booking_repository.datetime.now(tz) is frozen without freezegun."""

    @classmethod
    def now(cls, tz: tzinfo | None = None) -> datetime:
        if tz is None:
            return _FROZEN_UTC.replace(tzinfo=None)
        return _FROZEN_UTC.astimezone(tz)


def test_find_available_slots_closed_day_returns_empty():
    repo = _repo_with_empty_bookings()
    slots = repo.find_available_slots(
        "tenant-1",
        "staff-1",
        60,
        date(2026, 8, 5),
        "Alex",
        "UTC",
        None,
    )
    assert slots == []
    repo._client.table.assert_not_called()


def test_find_available_slots_custom_day_hours_narrows_window(monkeypatch):
    # Freeze "now" to a future calendar day so today's past-slot filter is inert.
    monkeypatch.setattr("app.db.booking_repository.datetime", _FixedDatetime)
    repo = _repo_with_empty_bookings()
    slots = repo.find_available_slots(
        "tenant-1",
        "staff-1",
        60,
        date(2026, 8, 6),
        "Alex",
        "UTC",
        (time(10, 0), time(12, 0)),
    )
    times = [slot.time for slot in slots]
    # 60-minute service, 30-min granularity, window 10:00–12:00 → starts at 10:00, 10:30, 11:00
    assert times == ["10:00", "10:30", "11:00"]
    assert all(slot.staff == "Alex" for slot in slots)
    assert all(slot.date == "2026-08-06" for slot in slots)


def test_find_available_slots_skips_past_times_for_today(monkeypatch):
    monkeypatch.setattr("app.db.booking_repository.datetime", _FixedDatetime)
    repo = _repo_with_empty_bookings()
    slots = repo.find_available_slots(
        "tenant-1",
        "staff-1",
        60,
        date(2026, 8, 5),
        "Alex",
        "UTC",
        (time(10, 0), time(17, 0)),
    )
    times = [slot.time for slot in slots]
    # Frozen now is 14:00 UTC; morning slots must be excluded.
    assert "10:00" not in times
    assert "13:30" not in times
    assert times[0] == "14:00"
    assert "16:00" in times


def test_find_available_slots_future_date_keeps_morning_slots(monkeypatch):
    monkeypatch.setattr("app.db.booking_repository.datetime", _FixedDatetime)
    repo = _repo_with_empty_bookings()
    slots = repo.find_available_slots(
        "tenant-1",
        "staff-1",
        60,
        date(2026, 8, 6),
        "Alex",
        "UTC",
        (time(10, 0), time(12, 0)),
    )
    times = [slot.time for slot in slots]
    assert times == ["10:00", "10:30", "11:00"]


def test_get_services_by_ids_empty_skips_query():
    client = MagicMock()
    repo = BookingRepository(client)
    assert repo.get_services_by_ids("tenant-1", []) == {}
    client.table.assert_not_called()


def test_get_services_by_ids_batches_and_dedupes():
    client = MagicMock()
    result = MagicMock()
    result.data = [
        {
            "id": "svc-1",
            "name": "Haircut",
            "duration_minutes": 60,
            "price": None,
            "price_min": 30.0,
            "price_max": 50.0,
            "price_unit": "from",
            "requires_consultation": False,
        },
        {
            "id": "svc-2",
            "name": "Color",
            "duration_minutes": 90,
            "price": None,
            "price_min": 80.0,
            "price_max": 120.0,
            "price_unit": "range",
            "requires_consultation": False,
        },
    ]
    (
        client.table.return_value.select.return_value.eq.return_value.in_.return_value.execute
    ).return_value = result
    repo = BookingRepository(client)

    services = repo.get_services_by_ids(
        "tenant-1",
        ["svc-1", "svc-2", "svc-1"],
    )

    assert set(services) == {"svc-1", "svc-2"}
    assert services["svc-1"].name == "Haircut"
    assert services["svc-2"].name == "Color"
    client.table.assert_called_once_with("services")
    in_call = client.table.return_value.select.return_value.eq.return_value.in_
    in_call.assert_called_once_with("id", ["svc-1", "svc-2"])


def test_find_services_by_partial_name_matches_and_sorts(monkeypatch):
    from app.db.booking_repository import ServiceRecord

    services = [
        ServiceRecord(id="2", name="Women's Haircut", duration_minutes=45),
        ServiceRecord(id="1", name="Men's Haircut", duration_minutes=30),
        ServiceRecord(id="3", name="Color", duration_minutes=90),
        ServiceRecord(id="4", name="Kids Cut", duration_minutes=20),
    ]
    monkeypatch.setattr(
        "app.db.tenant_static_cache.get_cached_tenant_services",
        lambda tenant_id, loader: services,
    )
    repo = BookingRepository(MagicMock())

    found = repo.find_services_by_partial_name("tenant-1", "haircut")
    assert [service.name for service in found] == [
        "Men's Haircut",
        "Women's Haircut",
    ]

    assert repo.find_services_by_partial_name("tenant-1", "  ") == []
    assert repo.find_services_by_partial_name("tenant-1", "massage") == []
    assert [s.name for s in repo.find_services_by_partial_name("tenant-1", "color")] == [
        "Color"
    ]
