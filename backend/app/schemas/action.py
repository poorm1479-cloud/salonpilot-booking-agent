# NOTE: keep in sync with shared/types/action.ts
from enum import StrEnum
from typing import Any, Literal

from pydantic import BaseModel, model_validator

from app.schemas.enums.action import ActionEnum

InvalidBookingField = Literal["service", "date", "time", "staff", "phone"]


class ActionErrorCode(StrEnum):
    SLOT_CONFLICT = "SLOT_CONFLICT"
    VALIDATION_FAILED = "VALIDATION_FAILED"
    UNAVAILABLE = "UNAVAILABLE"
    FULLY_BOOKED = "FULLY_BOOKED"
    SYSTEM_ERROR = "SYSTEM_ERROR"
    ONBOARDING_INCOMPLETE = "ONBOARDING_INCOMPLETE"


class ActionExecutionError(Exception):
    """Raised by booking actions; converted to ActionSummary in the executor."""

    def __init__(
        self,
        message: str,
        *,
        error_code: ActionErrorCode,
        invalid_field: InvalidBookingField | None = None,
    ) -> None:
        super().__init__(message)
        self.error_code = error_code
        self.invalid_field = invalid_field


class ActionCommand(BaseModel):
    """Planned action from the decision engine (not yet executed)."""

    command_type: ActionEnum


class ActionSummary(BaseModel):
    command_type: ActionEnum
    input: dict[str, Any]
    success: bool
    result_summary: Any
    duration_ms: int
    error: str | None = None
    error_code: ActionErrorCode | None = None
    invalid_field: InvalidBookingField | None = None

    @model_validator(mode="after")
    def failure_requires_error_code(self) -> "ActionSummary":
        if not self.success and self.error_code is None:
            raise ValueError("error_code is required when success is False")
        return self
