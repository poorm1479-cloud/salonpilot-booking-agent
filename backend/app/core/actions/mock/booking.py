from typing import Any

from app.schemas.state import BookingState


def mock_search_slots(booking: BookingState) -> list[dict[str, str]]:
    return [
        {
            "date": booking.date or "2026-08-01",
            "time": booking.time or "15:00",
            "staff": booking.staff or "Jane",
        }
    ]


def mock_create_booking(booking: BookingState) -> dict[str, Any]:
    return {
        "booking_id": "mock-booking-001",
        "status": "confirmed",
        "service": booking.service,
        "date": booking.date,
        "time": booking.time,
        "staff": booking.staff or "Jane",
    }


def mock_cancel_booking(booking: BookingState) -> dict[str, Any]:
    return {
        "booking_id": "mock-booking-001",
        "status": "cancelled",
        "service": booking.service,
        "date": booking.date,
        "time": booking.time,
    }
