from __future__ import annotations

import logging
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

from app.db.serpapi_client import PlaceSearchResult

logger = logging.getLogger(__name__)

ServiceType = Literal["core", "add_on", "package", "amenity"]
PriceUnit = Literal["fixed", "starting_at", "range", "consultation_required"]
_ALLOWED_SERVICE_TYPES = frozenset({"core", "add_on", "package", "amenity"})


class SalonService(BaseModel):
    name: str
    price_min: float | None = None
    price_max: float | None = None
    duration_min: int | None = None
    category: str | None = None
    service_type: ServiceType = "core"
    requires_consultation: bool = False
    price_unit: PriceUnit | None = None
    included_items: list[str] | None = None


class SalonProfile(BaseModel):
    """UI-friendly summary derived from SKAE ServiceCatalog (+ optional extras)."""

    description: str | None = None
    services: list[SalonService] = Field(default_factory=list)
    amenities: list[str] = Field(default_factory=list)
    specialties: list[str] = Field(default_factory=list)
    business_hours: dict[str, str] | None = None
    social_links: dict[str, str] | None = None
    confidence: Literal["high", "medium", "low"] = "low"
    provider_used: Literal["groq", "openai"] | None = None


class ServiceCatalogItem(BaseModel):
    category: str = "General"
    name: str
    price_min: float | None = None
    price_max: float | None = None
    price_unit: PriceUnit | None = None
    duration_min: int | None = None
    source_page: str | None = None
    service_type: ServiceType = "core"
    requires_consultation: bool = False
    included_items: list[str] | None = None

    @field_validator("service_type", mode="before")
    @classmethod
    def coerce_unknown_service_type(cls, value: Any) -> str:
        if value in _ALLOWED_SERVICE_TYPES:
            return value
        if value is None or value == "":
            return "core"
        logger.warning("Unknown service_type %r coerced to 'core'", value)
        return "core"


class ServiceCatalog(BaseModel):
    items: list[ServiceCatalogItem] = Field(default_factory=list)
    description: str | None = None
    extraction_confidence: Literal["high", "medium", "low"] = "low"
    pages_used: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    provider_used: Literal["groq", "openai"] | None = None


class PlacesDetailsPayload(BaseModel):
    place_id: str
    name: str
    formatted_address: str
    lat: float
    lng: float
    website: str | None = None
    phone: str | None = None
    weekday_text: list[str] | None = None


class OnboardingEnrichmentResult(BaseModel):
    places_details: PlacesDetailsPayload | None = None
    service_catalog: ServiceCatalog | None = None
    salon_profile: SalonProfile | None = None
    website_url: str | None = None
    sources_used: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class EnrichOnboardingRequest(BaseModel):
    place_id: str | None = None
    serp_result: PlaceSearchResult


EnrichStage = Literal[
    "places",
    "discovery",
    "fetch",
    "merge",
    "ai_extract",
    "done",
]

StageStatus = Literal["started", "done", "done_with_warnings", "skipped", "failed"]


class EnrichStageEvent(BaseModel):
    type: Literal["stage"] = "stage"
    stage: EnrichStage
    status: StageStatus
    message: str
    detail: str | None = None
    current: int | None = None
    total: int | None = None


class EnrichFetchPageEvent(BaseModel):
    type: Literal["fetch_page"] = "fetch_page"
    url: str
    index: int
    total: int
    status: Literal["fetching", "ok", "failed"]
    message: str | None = None


class EnrichResultEvent(BaseModel):
    type: Literal["result"] = "result"
    data: OnboardingEnrichmentResult


class EnrichErrorEvent(BaseModel):
    type: Literal["error"] = "error"
    message: str
    recoverable: bool = True


EnrichProgressEvent = (
    EnrichStageEvent | EnrichFetchPageEvent | EnrichResultEvent | EnrichErrorEvent
)


def event_to_dict(event: EnrichProgressEvent) -> dict[str, Any]:
    return event.model_dump(mode="json")


def catalog_to_salon_profile(catalog: ServiceCatalog) -> SalonProfile:
    services: list[SalonService] = []
    amenities: list[str] = []
    for item in catalog.items:
        if item.service_type == "amenity":
            amenities.append(item.name)
            continue
        services.append(
            SalonService(
                name=item.name,
                price_min=item.price_min,
                price_max=item.price_max,
                duration_min=item.duration_min,
                category=item.category,
                service_type=item.service_type,
                requires_consultation=item.requires_consultation,
                price_unit=item.price_unit,
                included_items=list(item.included_items) if item.included_items else None,
            )
        )
    return SalonProfile(
        description=catalog.description,
        services=services,
        amenities=amenities,
        confidence=catalog.extraction_confidence,
        provider_used=catalog.provider_used,
    )
