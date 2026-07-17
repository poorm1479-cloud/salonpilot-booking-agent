# NOTE: keep in sync with shared/types/nlu.ts
from typing import Any, Literal

from pydantic import BaseModel

from app.schemas.enums.intent import IntentEnum


class EntityValue(BaseModel):
    raw_text: str
    resolved: Any | None = None
    confidence: float


class IntentResult(BaseModel):
    intent: IntentEnum
    confidence: float


class EntityResult(BaseModel):
    entities: dict[str, str]


class NluResult(BaseModel):
    intent: IntentEnum
    confidence: float
    entities: dict[str, EntityValue]
    provider_used: Literal["groq", "openai", "mock"] | None = None
    provider_timing_ms: float | None = None
