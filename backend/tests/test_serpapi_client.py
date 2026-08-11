"""Tests for SerpApi place search client, cache, and rate limiting."""

from __future__ import annotations

from unittest.mock import patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.api.rate_limit import IPRateLimiter, reset_serpapi_search_rate_limiter
from app.db.serpapi_client import (
    PlaceSearchResult,
    SerpApiError,
    clear_search_cache,
    search_places,
)
from app.main import app
from tests.auth_helpers import make_es256_access_token

client = TestClient(app)


def _auth_headers(user_id: str = "user-serpapi") -> dict[str, str]:
    return {"Authorization": f"Bearer {make_es256_access_token(sub=user_id)}"}

SERPAPI_FIXTURE = {
    "local_results": [
        {
            "position": 1,
            "title": "Luxe Hair Studio",
            "place_id": "ChIJtest123",
            "data_id": "0xabc:0xdef",
            "gps_coordinates": {
                "latitude": 41.8781,
                "longitude": -87.6298,
            },
            "address": "123 Main St, Chicago, IL 60601",
        },
        {
            "position": 2,
            "title": "Missing Address Salon",
            "place_id": "ChIJnoaddress",
            "gps_coordinates": {
                "latitude": 41.88,
                "longitude": -87.63,
            },
        },
        {
            "position": 3,
            "title": "Missing Coordinates Salon",
            "address": "456 Oak St, Chicago, IL",
        },
    ]
}


@pytest.fixture(autouse=True)
def _reset_serpapi_state(monkeypatch: pytest.MonkeyPatch) -> None:
    clear_search_cache()
    reset_serpapi_search_rate_limiter()
    monkeypatch.setenv("SERPAPI_API_KEY", "test-serpapi-key")


@patch("app.db.serpapi_client._fetch_from_serpapi")
def test_search_places_delegates_to_fetch(mock_fetch):
    mock_fetch.return_value = [
        PlaceSearchResult(
            name="Luxe Hair Studio",
            formatted_address="123 Main St, Chicago, IL 60601",
            lat=41.8781,
            lng=-87.6298,
            google_place_id="ChIJtest123",
        )
    ]

    results = search_places("Luxe Hair Chicago")

    assert len(results) == 1
    assert results[0].name == "Luxe Hair Studio"
    assert results[0].formatted_address == "123 Main St, Chicago, IL 60601"
    assert results[0].lat == 41.8781
    assert results[0].lng == -87.6298
    assert results[0].google_place_id == "ChIJtest123"
    mock_fetch.assert_called_once_with("Luxe Hair Chicago")


@patch("app.db.serpapi_client.httpx.get")
def test_search_places_parses_raw_serpapi_payload(mock_get):
    mock_get.return_value.raise_for_status = lambda: None
    mock_get.return_value.json.return_value = SERPAPI_FIXTURE

    results = search_places("hair salon chicago")

    assert len(results) == 1
    assert results[0].name == "Luxe Hair Studio"
    assert results[0].google_place_id == "ChIJtest123"
    mock_get.assert_called_once()


@patch("app.db.serpapi_client.httpx.get")
def test_search_places_uses_cache_on_second_call(mock_get, caplog):
    import logging

    caplog.set_level(logging.INFO, logger="app.db.serpapi_client")
    mock_get.return_value.raise_for_status = lambda: None
    mock_get.return_value.json.return_value = SERPAPI_FIXTURE

    first = search_places("Hair Salon Chicago")
    second = search_places("  hair salon chicago  ")

    assert first == second
    assert mock_get.call_count == 1
    assert caplog.text.count("SerpApi call:") == 1


@patch("app.db.serpapi_client.httpx.get")
def test_search_places_api_error_raises(mock_get):
    mock_get.return_value.raise_for_status = lambda: None
    mock_get.return_value.json.return_value = {"error": "Invalid API key."}

    with pytest.raises(SerpApiError, match="Invalid API key"):
        search_places("hair salon")


@patch("app.db.serpapi_client.httpx.get")
def test_search_places_empty_results(mock_get):
    mock_get.return_value.raise_for_status = lambda: None
    mock_get.return_value.json.return_value = {"local_results": []}

    assert search_places("zzzznonexistent") == []


def test_search_places_missing_api_key(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("SERPAPI_API_KEY", raising=False)
    clear_search_cache()

    with pytest.raises(SerpApiError, match="SERPAPI_API_KEY"):
        search_places("hair salon")


def test_ip_rate_limiter_blocks_after_max_requests():
    limiter = IPRateLimiter(max_requests=2, window_seconds=60)

    limiter.check("127.0.0.1")
    limiter.check("127.0.0.1")

    with pytest.raises(HTTPException) as exc_info:
        limiter.check("127.0.0.1")

    assert exc_info.value.status_code == 429


@patch("app.api.tenants.search_places", return_value=[])
def test_search_places_endpoint_rejects_short_query(mock_search):
    response = client.get(
        "/tenants/search-places",
        params={"query": "ab"},
        headers=_auth_headers(),
    )
    assert response.status_code == 422
    mock_search.assert_not_called()


@patch("app.api.tenants.search_places")
def test_search_places_endpoint_returns_results(mock_search):
    mock_search.return_value = [
        PlaceSearchResult(
            name="Salon A",
            formatted_address="1 Main St",
            lat=41.0,
            lng=-87.0,
            google_place_id="ChIJabc",
        )
    ]

    response = client.get(
        "/tenants/search-places",
        params={"query": "salon"},
        headers=_auth_headers(),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["results"][0]["name"] == "Salon A"
    assert body["results"][0]["google_place_id"] == "ChIJabc"


@patch("app.api.rate_limit._serpapi_user_limiter")
@patch("app.api.tenants.search_places", return_value=[])
def test_search_places_endpoint_applies_rate_limit_dependency(
    mock_search,
    mock_limiter,
):
    mock_limiter.check.side_effect = HTTPException(status_code=429, detail="limited")

    response = client.get(
        "/tenants/search-places",
        params={"query": "salon"},
        headers=_auth_headers(),
    )

    assert response.status_code == 429
    mock_search.assert_not_called()


def test_search_places_endpoint_rejects_anonymous():
    response = client.get("/tenants/search-places", params={"query": "salon"})
    assert response.status_code == 401
