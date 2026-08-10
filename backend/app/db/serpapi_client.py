from __future__ import annotations

import logging
import os
import time
from typing import Any

import httpx
from pydantic import BaseModel

logger = logging.getLogger(__name__)

_SERPAPI_SEARCH_URL = "https://serpapi.com/search.json"
_CACHE_TTL_SECONDS = 600

_cache: dict[str, tuple[float, list["PlaceSearchResult"]]] = {}


class PlaceSearchResult(BaseModel):
    name: str
    formatted_address: str
    lat: float
    lng: float
    google_place_id: str | None = None
    website: str | None = None


class SerpApiError(Exception):
    """SerpApi request failed or returned an error payload."""


def _normalize_query(query: str) -> str:
    return query.strip().lower()


def _get_api_key() -> str:
    api_key = os.getenv("SERPAPI_API_KEY")
    if not api_key:
        raise SerpApiError("SERPAPI_API_KEY is not configured")
    return api_key


def _parse_local_result(item: dict[str, Any]) -> PlaceSearchResult | None:
    title = item.get("title")
    address = item.get("address")
    if not isinstance(title, str) or not title.strip():
        return None
    if not isinstance(address, str) or not address.strip():
        return None

    gps = item.get("gps_coordinates")
    if not isinstance(gps, dict):
        return None
    latitude = gps.get("latitude")
    longitude = gps.get("longitude")
    if not isinstance(latitude, (int, float)) or not isinstance(longitude, (int, float)):
        return None

    place_id = item.get("place_id")
    google_place_id = place_id.strip() if isinstance(place_id, str) and place_id.strip() else None

    website_raw = item.get("website")
    website = (
        website_raw.strip()
        if isinstance(website_raw, str) and website_raw.strip()
        else None
    )

    return PlaceSearchResult(
        name=title.strip(),
        formatted_address=address.strip(),
        lat=float(latitude),
        lng=float(longitude),
        google_place_id=google_place_id,
        website=website,
    )


def _parse_search_response(payload: dict[str, Any]) -> list[PlaceSearchResult]:
    error = payload.get("error")
    if isinstance(error, str) and error.strip():
        raise SerpApiError(error.strip())

    local_results = payload.get("local_results")
    if not isinstance(local_results, list):
        return []

    parsed: list[PlaceSearchResult] = []
    for item in local_results:
        if not isinstance(item, dict):
            continue
        result = _parse_local_result(item)
        if result is not None:
            parsed.append(result)
    return parsed


def _fetch_from_serpapi(query: str) -> list[PlaceSearchResult]:
    try:
        response = httpx.get(
            _SERPAPI_SEARCH_URL,
            params={
                "engine": "google_maps",
                "type": "search",
                "q": query,
                "api_key": _get_api_key(),
            },
            timeout=20.0,
        )
        response.raise_for_status()
        payload: dict[str, Any] = response.json()
    except SerpApiError:
        raise
    except (httpx.HTTPError, ValueError) as exc:
        raise SerpApiError("SerpApi request failed") from exc

    return _parse_search_response(payload)


def clear_search_cache() -> None:
    """Clear in-memory search cache (for tests)."""
    _cache.clear()


def search_places(query: str) -> list[PlaceSearchResult]:
    """Search salons/places via SerpApi Google Maps engine with a 10-minute cache."""
    normalized = _normalize_query(query)
    if not normalized:
        return []

    now = time.monotonic()
    cached = _cache.get(normalized)
    if cached is not None:
        cached_at, cached_results = cached
        if now - cached_at < _CACHE_TTL_SECONDS:
            return list(cached_results)

    logger.info("SerpApi call: query=%s (cache miss)", query.strip())
    results = _fetch_from_serpapi(query.strip())
    _cache[normalized] = (now, results)
    return results
