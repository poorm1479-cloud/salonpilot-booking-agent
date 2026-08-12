"""Schemas for confirmed salon services (owner-reviewed, DB-backed)."""

# TODO: services.price column is now unused; drop in a future migration once confirmed safe

from __future__ import annotations

from datetime import datetime
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field, field_validator, model_validator

from app.schemas.onboarding import ServiceCatalogItem

_NAME_MAX_LEN = 200
_CATEGORY_MAX_LEN = 100
_INCLUDED_ITEM_MAX_LEN = 200
_INCLUDED_ITEMS_MAX_COUNT = 50
_DURATION_MAX = 1440


class ServiceType(StrEnum):
    core = "core"
    add_on = "add_on"
    package = "package"
    amenity = "amenity"


class ServiceSource(StrEnum):
    ai_extracted = "ai_extracted"
    manual = "manual"
    edited = "edited"


class PriceUnit(StrEnum):
    fixed = "fixed"
    starting_at = "starting_at"
    range = "range"
    consultation_required = "consultation_required"


class ServiceTone(StrEnum):
    accent = "accent"
    ink = "ink"
    coral = "coral"
    teal = "teal"
    amber = "amber"
    sky = "sky"
    rose = "rose"
    violet = "violet"
    mint = "mint"
    plum = "plum"
    slate = "slate"
    berry = "berry"


class ServiceCreate(BaseModel):
    """Confirmed service payload for bulk save (duration required)."""

    name: str = Field(min_length=1, max_length=_NAME_MAX_LEN)
    duration_minutes: int = Field(gt=0, le=_DURATION_MAX)
    category: str = Field(default="General", max_length=_CATEGORY_MAX_LEN)
    tone: ServiceTone | None = None
    image_url: str | None = Field(default=None, max_length=2048)
    image_urls: list[str] | None = None
    # deprecated — use price_min/price_max instead
    # Dual-written for RPC/legacy column compatibility until services.price is dropped.
    price: float | None = None
    price_min: float | None = Field(default=None, ge=0)
    price_max: float | None = Field(default=None, ge=0)
    price_unit: PriceUnit | None = None
    service_type: ServiceType = ServiceType.core
    requires_consultation: bool = False
    included_items: list[str] | None = None
    source: ServiceSource = ServiceSource.manual
    is_active: bool = True

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed:
            raise ValueError("name must not be blank")
        return trimmed

    @field_validator("included_items")
    @classmethod
    def validate_included_items(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        if len(value) > _INCLUDED_ITEMS_MAX_COUNT:
            raise ValueError(
                f"included_items must contain at most {_INCLUDED_ITEMS_MAX_COUNT} items"
            )
        for entry in value:
            if len(entry) > _INCLUDED_ITEM_MAX_LEN:
                raise ValueError(
                    f"included_items entries must be at most {_INCLUDED_ITEM_MAX_LEN} characters"
                )
        return value

    @model_validator(mode="after")
    def validate_price_range(self) -> ServiceCreate:
        if (
            self.price_min is not None
            and self.price_max is not None
            and self.price_min > self.price_max
        ):
            raise ValueError("price_min must not exceed price_max")
        return self


class ServiceOut(BaseModel):
    id: str
    tenant_id: str
    name: str
    duration_minutes: int
    category: str = "General"
    tone: ServiceTone | None = None
    image_url: str | None = Field(default=None, max_length=2048)
    image_urls: list[str] | None = None
    # deprecated — use price_min/price_max instead
    price: float | None = None
    price_min: float | None = None
    price_max: float | None = None
    price_unit: PriceUnit | None = None
    service_type: ServiceType = ServiceType.core
    requires_consultation: bool = False
    included_items: list[str] | None = None
    source: ServiceSource = ServiceSource.manual
    is_active: bool = True
    created_at: datetime | None = None


class BulkReplaceServicesRequest(BaseModel):
    services: list[ServiceCreate] = Field(min_length=1)
    amenities: list[str] = Field(default_factory=list)


class BulkReplaceServicesResponse(BaseModel):
    tenant_id: str
    services: list[ServiceOut]
    amenities: list[str] = Field(default_factory=list)
    onboarding_completed_at: datetime | None = None


class ListTenantServicesResponse(BaseModel):
    tenant_id: str
    services: list[ServiceOut]
    amenities: list[str] = Field(default_factory=list)


class UpdateBusinessHoursRequest(BaseModel):
    business_hours: dict[str, Any]


class UpdateBusinessHoursResponse(BaseModel):
    tenant_id: str
    business_hours: dict[str, Any]
    onboarding_completed_at: datetime | None = None


class GetBusinessHoursResponse(BaseModel):
    tenant_id: str
    business_hours: dict[str, Any] | None = None


def service_catalog_item_to_service_create(
    item: ServiceCatalogItem,
    *,
    duration_minutes: int | None = None,
    source: ServiceSource = ServiceSource.ai_extracted,
) -> ServiceCreate:
    """Map an SKAE draft item into a confirmable ServiceCreate.

    ``ServiceCatalogItem.duration_min`` may be missing; callers must supply
    ``duration_minutes`` (or ensure the item already has duration_min) before
    confirm-save. Amenities should not go through this path — use tenants.amenities.
    """
    resolved_duration = (
        duration_minutes if duration_minutes is not None else item.duration_min
    )
    if resolved_duration is None:
        raise ValueError(
            f"duration_minutes is required to confirm service {item.name!r}"
        )

    price_unit = None
    if item.price_unit is not None:
        price_unit = PriceUnit(item.price_unit)

    return ServiceCreate(
        name=item.name,
        duration_minutes=int(resolved_duration),
        category=item.category or "General",
        # deprecated dual-write — prefer price_min/price_max readers
        price=item.price_min,
        price_min=item.price_min,
        price_max=item.price_max,
        price_unit=price_unit,
        service_type=ServiceType(item.service_type),
        requires_consultation=item.requires_consultation,
        included_items=list(item.included_items) if item.included_items else None,
        source=source,
        is_active=True,
    )


def service_create_to_rpc_payload(item: ServiceCreate) -> dict[str, Any]:
    payload = item.model_dump(mode="json")
    if payload.get("included_items") is None:
        payload.pop("included_items", None)
    if payload.get("price_unit") is None:
        payload.pop("price_unit", None)
    if payload.get("tone") is None:
        payload.pop("tone", None)
    if payload.get("image_url") is None:
        payload.pop("image_url", None)
    if payload.get("image_urls") is None:
        payload.pop("image_urls", None)
    return payload
