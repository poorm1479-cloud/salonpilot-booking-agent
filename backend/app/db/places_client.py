from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Any

import httpx

_PLACE_DETAILS_URL = "https://maps.googleapis.com/maps/api/place/details/json"
_BASIC_FIELDS = "place_id,name,formatted_address,geometry/location"
_CONTACT_FIELDS = (
    "place_id,name,formatted_address,geometry/location,"
    "website,formatted_phone_number,opening_hours"
)


class PlaceLookupError(Exception):
    """Place Details lookup failed or returned no usable result."""


@dataclass(frozen=True)
class PlaceDetails:
    place_id: str
    name: str
    formatted_address: str
    lat: float
    lng: float
    website: str | None = None
    phone: str | None = None
    weekday_text: list[str] | None = None


def google_places_enabled() -> bool:
    """True when GOOGLE_PLACES_API_KEY is configured."""
    return bool((os.getenv("GOOGLE_PLACES_API_KEY") or "").strip())


def fetch_place_details(
    place_id: str,
    *,
    include_contact: bool = False,
) -> PlaceDetails:
    """Calls Google Place Details API.

    By default fields are limited to Basic tier (place_id, name,
    formatted_address, geometry/location) to minimize cost.
    When include_contact=True, also requests website, phone, and opening hours
    (Contact Data SKU — used by onboarding enrichment).

    Returns PlaceDetails.
    Raises PlaceLookupError if the place_id is invalid or the API call fails.
    """
    if not google_places_enabled():
        raise PlaceLookupError("GOOGLE_PLACES_API_KEY is not configured")

    api_key = (os.getenv("GOOGLE_PLACES_API_KEY") or "").strip()
    fields = _CONTACT_FIELDS if include_contact else _BASIC_FIELDS

    try:
        response = httpx.get(
            _PLACE_DETAILS_URL,
            params={
                "place_id": place_id,
                "fields": fields,
                "key": api_key,
            },
            timeout=15.0,
        )
        response.raise_for_status()
        payload: dict[str, Any] = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise PlaceLookupError("Place Details request failed") from exc

    status = payload.get("status")
    if status not in ("OK",):
        raise PlaceLookupError(
            f"Place Details API status: {status or 'UNKNOWN'}"
        )

    result = payload.get("result")
    if not isinstance(result, dict):
        raise PlaceLookupError("Place Details response missing result")

    geometry = result.get("geometry")
    if not isinstance(geometry, dict):
        raise PlaceLookupError("Place Details response missing geometry")
    location = geometry.get("location")
    if not isinstance(location, dict):
        raise PlaceLookupError("Place Details response missing location")

    name = result.get("name")
    formatted_address = result.get("formatted_address")
    lat = location.get("lat")
    lng = location.get("lng")

    if not isinstance(name, str) or not name.strip():
        raise PlaceLookupError("Place Details response missing name")
    if not isinstance(formatted_address, str) or not formatted_address.strip():
        raise PlaceLookupError("Place Details response missing formatted_address")
    if not isinstance(lat, (int, float)) or not isinstance(lng, (int, float)):
        raise PlaceLookupError("Place Details response missing lat/lng")

    website = result.get("website")
    phone = result.get("formatted_phone_number")
    opening_hours = result.get("opening_hours")
    weekday_text: list[str] | None = None
    if isinstance(opening_hours, dict):
        raw_days = opening_hours.get("weekday_text")
        if isinstance(raw_days, list):
            weekday_text = [str(day) for day in raw_days if isinstance(day, str)]

    return PlaceDetails(
        place_id=place_id,
        name=name.strip(),
        formatted_address=formatted_address.strip(),
        lat=float(lat),
        lng=float(lng),
        website=website.strip() if isinstance(website, str) and website.strip() else None,
        phone=phone.strip() if isinstance(phone, str) and phone.strip() else None,
        weekday_text=weekday_text or None,
    )
