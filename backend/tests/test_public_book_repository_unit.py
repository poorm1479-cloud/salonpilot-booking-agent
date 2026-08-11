"""Unit tests for public book RPC error mapping (anon path)."""

from postgrest.exceptions import APIError

from app.db.public_book_repository import map_public_book_api_error


def _api_error(message: str, code: str = "P0001") -> APIError:
    return APIError({"message": message, "code": code, "details": None, "hint": None})


def test_map_pb404():
    exc = map_public_book_api_error(_api_error("PB404:Booking page not found"))
    assert exc.status_code == 404
    assert exc.detail == "Booking page not found"


def test_map_pb409():
    exc = map_public_book_api_error(_api_error("PB409:That time is no longer available"))
    assert exc.status_code == 409
    assert exc.detail == "That time is no longer available"


def test_map_pb422():
    exc = map_public_book_api_error(_api_error("PB422:Enter a valid phone number"))
    assert exc.status_code == 422


def test_map_exclusion_constraint():
    exc = map_public_book_api_error(
        _api_error("conflict with exclusion constraint", code="23P01")
    )
    assert exc.status_code == 409
    assert exc.detail == "That time is no longer available"


def test_map_unknown_falls_back_to_500():
    exc = map_public_book_api_error(_api_error("something else", code="XX000"))
    assert exc.status_code == 500
