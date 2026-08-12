"""Schemas for public Book Link (Browse & Pick) endpoints."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field, field_validator


class PublicServiceOut(BaseModel):
    id: str
    name: str
    duration_minutes: int
    price_min: float | None = None
    price_max: float | None = None
    price_unit: str | None = None
    category: str = "General"
    tone: str | None = None
    image_url: str | None = None
    image_urls: list[str] | None = None
    requires_consultation: bool = False


class PublicBookPageResponse(BaseModel):
    slug: str
    name: str
    address: str | None = None
    timezone: str
    business_hours: dict[str, Any] | None = None
    amenities: list[str] = Field(default_factory=list)
    services: list[PublicServiceOut] = Field(default_factory=list)
    ai_assistant_enabled: bool = False


class PublicSlotOut(BaseModel):
    date: str
    time: str
    staff_id: str
    staff_name: str
    available: bool = True


class PublicSlotsResponse(BaseModel):
    slots: list[PublicSlotOut]


class PublicCreateBookingRequest(BaseModel):
    service_id: str
    date: str = Field(..., min_length=10, max_length=10)
    time: str = Field(..., min_length=4, max_length=5)
    customer_name: str = Field(..., min_length=1, max_length=120)
    customer_phone: str = Field(..., min_length=7, max_length=32)
    staff_id: str | None = None
    customer_email: str | None = Field(default=None, max_length=254)
    notes: str | None = Field(default=None, max_length=500)


class PublicCreateBookingResponse(BaseModel):
    booking_id: str
    status: str
    service_name: str
    date: str
    time: str
    staff_name: str
    customer_name: str


class UpdatePublicSlugRequest(BaseModel):
    public_slug: str = Field(..., min_length=2, max_length=32)


class UpdatePublicSlugResponse(BaseModel):
    tenant_id: str
    public_slug: str


class TenantBookLinkResponse(BaseModel):
    tenant_id: str
    name: str
    public_slug: str
    book_path: str


class PublicChatSessionResponse(BaseModel):
    session_id: str


class PublicChatTurnRequest(BaseModel):
    session_id: str = Field(..., min_length=1)
    text: str = Field(..., min_length=1, max_length=2000)

    @field_validator("text")
    @classmethod
    def text_not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("text must not be empty")
        return value


class PublicChatTurnResponse(BaseModel):
    session_id: str
    user_text: str
    assistant_text: str
