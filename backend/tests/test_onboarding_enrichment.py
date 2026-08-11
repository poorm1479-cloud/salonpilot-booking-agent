from __future__ import annotations

import json
from collections.abc import AsyncIterator
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app.api.rate_limit import reset_enrichment_rate_limiter
from app.main import app
from app.schemas.onboarding import (
    EnrichResultEvent,
    EnrichStageEvent,
    OnboardingEnrichmentResult,
    ServiceCatalog,
    ServiceCatalogItem,
)
from tests.auth_helpers import make_es256_access_token


@pytest.fixture(autouse=True)
def _reset_limiter() -> None:
    reset_enrichment_rate_limiter()
    yield
    reset_enrichment_rate_limiter()


client = TestClient(app)

_SERP = {
    "name": "Mock Salon",
    "formatted_address": "123 Main St, Chicago, IL",
    "lat": 41.88,
    "lng": -87.63,
    "google_place_id": "ChIJmock",
    "website": "https://mock-salon.test",
}


def _auth_headers(user_id: str = "user-enrich") -> dict[str, str]:
    return {"Authorization": f"Bearer {make_es256_access_token(sub=user_id)}"}


def _parse_sse(body: str) -> list[dict]:
    events: list[dict] = []
    for chunk in body.split("\n\n"):
        data_line = ""
        for line in chunk.split("\n"):
            if line.startswith("data:"):
                data_line += line[5:].strip()
        if data_line:
            events.append(json.loads(data_line))
    return events


def test_enrich_stream_emits_skae_result() -> None:
    from app.schemas.onboarding import EnrichOnboardingRequest

    async def fake_stream(
        _request: EnrichOnboardingRequest,
    ) -> AsyncIterator[EnrichStageEvent | EnrichResultEvent]:
        yield EnrichStageEvent(
            stage="places",
            status="skipped",
            message="Google Places is not configured",
        )
        yield EnrichStageEvent(
            stage="discovery",
            status="done",
            message="Found 2 candidate page(s)",
        )
        yield EnrichStageEvent(
            stage="done",
            status="done",
            message="Almost done — please review the details",
        )
        yield EnrichResultEvent(
            data=OnboardingEnrichmentResult(
                places_details=None,
                service_catalog=ServiceCatalog(
                    items=[
                        ServiceCatalogItem(
                            category="Hair",
                            name="Cut",
                            price_min=40,
                            price_unit="fixed",
                        )
                    ],
                    description="Nice salon",
                    extraction_confidence="medium",
                    provider_used="openai",
                ),
                salon_profile=None,
                website_url="https://mock-salon.test",
                sources_used=["serpapi", "website_crawl", "ai_analysis"],
                warnings=[],
            )
        )

    with patch(
        "app.api.tenants.enrich_salon_onboarding_stream",
        side_effect=fake_stream,
    ):
        response = client.post(
            "/tenants/enrich-onboarding",
            json={"serp_result": _SERP},
            headers=_auth_headers(),
        )

    assert response.status_code == 200
    assert "text/event-stream" in response.headers["content-type"]
    events = _parse_sse(response.text)
    assert any(event.get("stage") == "discovery" for event in events)
    result_events = [event for event in events if event.get("type") == "result"]
    assert len(result_events) == 1
    assert result_events[0]["data"]["service_catalog"]["provider_used"] == "openai"


def test_enrich_onboarding_requires_auth() -> None:
    response = client.post("/tenants/enrich-onboarding", json={"serp_result": _SERP})
    assert response.status_code == 401


def test_enrich_onboarding_requires_serp_result() -> None:
    response = client.post(
        "/tenants/enrich-onboarding",
        json={},
        headers=_auth_headers(),
    )
    assert response.status_code == 422
