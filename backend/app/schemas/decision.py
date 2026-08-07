# NOTE: keep in sync with shared/types/decision.ts
from enum import StrEnum

from pydantic import BaseModel

from app.schemas.action import ActionCommand, InvalidBookingField
from app.schemas.enums.stage import StageEnum
from app.schemas.state import StateSnapshot


class DecisionType(StrEnum):
    ASK_MORE_INFO = "ASK_MORE_INFO"
    EXECUTE_ACTION = "EXECUTE_ACTION"
    CONFIRM = "CONFIRM"
    END = "END"


class DecisionSummary(BaseModel):
    decision_type: DecisionType
    reason: str
    had_action: bool
    action_command: ActionCommand | None = None
    response_prompt: str | None = None
    next_stage: StageEnum | None = None
    offered_slots: list[str] | None = None
    selected_slot_id: str | None = None
    clear_offered_slots: bool = False
    clear_booking_field: InvalidBookingField | None = None
    set_phone_confirmed: bool | None = None
    clear_customer_phone: bool = False
    offered_cancel_bookings: list[dict[str, str]] | None = None
    selected_cancel_booking: dict[str, str] | None = None
    clear_offered_cancel_bookings: bool = False
    offered_services: list[dict[str, str]] | None = None
    clear_offered_services: bool = False
    set_booking_service: str | None = None
    pending_cancel_booking_id: str | None = None
    pending_cancel_customer_name: str | None = None
    clear_pending_cancel: bool = False
    cancel_name_retry_used: bool | None = None
    clear_cancel_name_retry: bool = False
    next_state: StateSnapshot | None = None
