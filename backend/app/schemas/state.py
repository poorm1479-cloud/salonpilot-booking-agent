# NOTE: keep in sync with shared/types/state.ts
from pydantic import BaseModel, Field

from app.schemas.enums.stage import StageEnum


class BookingState(BaseModel):
    service: str | None = None
    # Catalog-verified service name; skip re-validation while this matches service.
    confirmed_service_name: str | None = None
    date: str | None = None
    time: str | None = None
    staff: str | None = None


class CustomerState(BaseModel):
    id: str | None = None
    name: str | None = None
    phone: str | None = None
    phone_confirmed: bool = False
    # Transient per-turn flag from NLU merge; not required for persistence.
    phone_format_invalid: bool = False


class StateSnapshot(BaseModel):
    stage: StageEnum
    booking: BookingState
    customer: CustomerState
    offered_slots: list[str]
    selected_slot_id: str | None = None
    offered_cancel_bookings: list[dict[str, str]] = Field(default_factory=list)
    offered_services: list[dict[str, str]] = Field(default_factory=list)
    pending_cancel_booking_id: str | None = None
    pending_cancel_customer_name: str | None = None
    cancel_name_retry_used: bool = False
    conversation_history: list[dict[str, str]] = Field(default_factory=list)
