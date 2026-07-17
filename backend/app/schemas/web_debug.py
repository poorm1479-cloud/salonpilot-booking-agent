from pydantic import BaseModel, Field, field_validator

from app.schemas.turn import TurnResult


class DebugTurnRequest(BaseModel):
    session_id: str
    text: str = Field(min_length=1)

    @field_validator("text")
    @classmethod
    def text_not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("text must not be empty")
        return value


class DebugTurnResponse(TurnResult):
    """Web debug channel payload; same shape as TurnResult for now."""
