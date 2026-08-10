from __future__ import annotations

import logging
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, ValidationInfo, field_validator, model_validator

from app.db.serpapi_client import PlaceSearchResult

logger = logging.getLogger(__name__)

ServiceType = Literal["core", "add_on", "package", "amenity"]
PriceUnit = Literal["fixed", "starting_at", "range", "consultation_required"]
_ALLOWED_SERVICE_TYPES = frozenset({"core", "add_on", "package", "amenity"})

_NAME_MAX_LEN = 200
_CATEGORY_MAX_LEN = 100
_SOURCE_PAGE_MAX_LEN = 500
_INCLUDED_ITEM_MAX_LEN = 200
_INCLUDED_ITEMS_MAX_COUNT = 50
_DURATION_MIN = 1
_DURATION_MAX = 1440


class SalonService(BaseModel):
    name: str = Field(max_length=_NAME_MAX_LEN)
    price_min: float | None = Field(default=None, ge=0)
    price_max: float | None = Field(default=None, ge=0)
    duration_min: int | None = Field(default=None, ge=_DURATION_MIN, le=_DURATION_MAX)
    category: str | None = Field(default=None, max_length=_CATEGORY_MAX_LEN)
    service_type: ServiceType = "core"
    requires_consultation: bool = False
    price_unit: PriceUnit | None = None
    included_items: (
        list[Annotated[str, Field(max_length=_INCLUDED_ITEM_MAX_LEN)]] | None
    ) = Field(default=None, max_length=_INCLUDED_ITEMS_MAX_COUNT)


class SalonProfile(BaseModel):
    """UI-friendly summary derived from SKAE ServiceCatalog (+ optional extras)."""

    business_name: str | None = None
    phone: str | None = None
    address: str | None = None
    description: str | None = None
    services: list[SalonService] = Field(default_factory=list)
    amenities: list[str] = Field(default_factory=list)
    specialties: list[str] = Field(default_factory=list)
    business_hours: dict[str, str] | None = None
    social_links: dict[str, str] | None = None
    confidence: Literal["high", "medium", "low"] = "low"
    provider_used: Literal["groq", "openai"] | None = None

    @field_validator("business_hours", mode="before")
    @classmethod
    def coerce_business_hours(cls, value: Any) -> Any:
        if value is None:
            return None
        if not isinstance(value, dict):
            return value
        cleaned: dict[str, str] = {}
        for raw_day, raw_hours in value.items():
            if raw_hours is None:
                continue
            day = str(raw_day).strip()
            hours = str(raw_hours).strip()
            if not day or not hours or hours.lower() in {"null", "none", "n/a"}:
                continue
            cleaned[day] = hours
        return cleaned or None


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

    @field_validator("price_min", "price_max", mode="before")
    @classmethod
    def coerce_non_negative_price(cls, value: Any, info: ValidationInfo) -> Any:
        if value is None or value == "":
            return None
        try:
            price = float(value)
        except (TypeError, ValueError):
            return value
        if price < 0:
            logger.warning(
                "%s %r coerced to None (negative)",
                info.field_name,
                value,
            )
            return None
        return value

    @field_validator("duration_min", mode="before")
    @classmethod
    def coerce_duration_min_range(cls, value: Any) -> Any:
        if value is None or value == "":
            return None
        try:
            duration = int(value)
        except (TypeError, ValueError):
            return value
        if duration < _DURATION_MIN or duration > _DURATION_MAX:
            logger.warning(
                "duration_min %r coerced to None (out of range [%s, %s])",
                value,
                _DURATION_MIN,
                _DURATION_MAX,
            )
            return None
        return value

    @field_validator("name", mode="before")
    @classmethod
    def coerce_name(cls, value: Any) -> Any:
        if value is None:
            return value
        if not isinstance(value, str):
            return value
        trimmed = value.strip()
        if not trimmed:
            logger.warning("name %r coerced to empty string after strip", value)
            return trimmed
        if len(trimmed) > _NAME_MAX_LEN:
            logger.warning(
                "name %r truncated to %s chars",
                trimmed,
                _NAME_MAX_LEN,
            )
            return trimmed[:_NAME_MAX_LEN]
        return trimmed

    @field_validator("category", mode="before")
    @classmethod
    def coerce_category(cls, value: Any) -> Any:
        if value is None or not isinstance(value, str):
            return value
        if len(value) > _CATEGORY_MAX_LEN:
            logger.warning(
                "category %r truncated to %s chars",
                value,
                _CATEGORY_MAX_LEN,
            )
            return value[:_CATEGORY_MAX_LEN]
        return value

    @field_validator("source_page", mode="before")
    @classmethod
    def coerce_source_page(cls, value: Any) -> Any:
        if value is None or not isinstance(value, str):
            return value
        if len(value) > _SOURCE_PAGE_MAX_LEN:
            logger.warning(
                "source_page %r truncated to %s chars",
                value,
                _SOURCE_PAGE_MAX_LEN,
            )
            return value[:_SOURCE_PAGE_MAX_LEN]
        return value

    @field_validator("included_items", mode="before")
    @classmethod
    def coerce_included_items(cls, value: Any) -> Any:
        if value is None:
            return None
        if not isinstance(value, list):
            return value
        items = value
        if len(items) > _INCLUDED_ITEMS_MAX_COUNT:
            logger.warning(
                "included_items length %r truncated to %s",
                len(items),
                _INCLUDED_ITEMS_MAX_COUNT,
            )
            items = items[:_INCLUDED_ITEMS_MAX_COUNT]
        coerced: list[Any] = []
        for entry in items:
            if isinstance(entry, str) and len(entry) > _INCLUDED_ITEM_MAX_LEN:
                logger.warning(
                    "included_items entry %r truncated to %s chars",
                    entry,
                    _INCLUDED_ITEM_MAX_LEN,
                )
                coerced.append(entry[:_INCLUDED_ITEM_MAX_LEN])
            else:
                coerced.append(entry)
        return coerced

    @model_validator(mode="after")
    def coerce_inverted_price_range(self) -> ServiceCatalogItem:
        if (
            self.price_min is not None
            and self.price_max is not None
            and self.price_min > self.price_max
        ):
            logger.warning(
                "price_min %r and price_max %r inverted; both coerced to None",
                self.price_min,
                self.price_max,
            )
            self.price_min = None
            self.price_max = None
        return self


class ServiceCatalog(BaseModel):
    items: list[ServiceCatalogItem] = Field(default_factory=list)
    business_name: str | None = None
    phone: str | None = None
    address: str | None = None
    business_hours: dict[str, str] | None = None
    description: str | None = None
    extraction_confidence: Literal["high", "medium", "low"] = "low"
    pages_used: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    provider_used: Literal["groq", "openai"] | None = None

    @field_validator("business_hours", mode="before")
    @classmethod
    def coerce_business_hours(cls, value: Any) -> Any:
        """Drop null/blank day entries so AI payloads with null hours still validate."""
        if value is None:
            return None
        if not isinstance(value, dict):
            return value
        cleaned: dict[str, str] = {}
        for raw_day, raw_hours in value.items():
            if raw_hours is None:
                continue
            day = str(raw_day).strip()
            hours = str(raw_hours).strip()
            if not day or not hours or hours.lower() in {"null", "none", "n/a"}:
                continue
            cleaned[day] = hours
        return cleaned or None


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
        business_name=catalog.business_name,
        phone=catalog.phone,
        address=catalog.address,
        description=catalog.description,
        services=services,
        amenities=amenities,
        business_hours=catalog.business_hours,
        confidence=catalog.extraction_confidence,
        provider_used=catalog.provider_used,
    )
