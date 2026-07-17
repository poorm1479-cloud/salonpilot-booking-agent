from pydantic import BaseModel, Field, field_validator

from app.schemas.enums.intent import IntentEnum

_INTENT_VALUES = frozenset(intent.value for intent in IntentEnum)


class RawLLMEntities(BaseModel):
    service: str | None = None
    date: str | None = None
    time: str | None = None
    staff: str | None = None
    customer_name: str | None = None
    phone: str | None = None
    confirmation: str | None = None


class RawLLMResponse(BaseModel):
    intent: str
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)
    entities: RawLLMEntities = Field(default_factory=RawLLMEntities)

    @field_validator("intent")
    @classmethod
    def intent_must_be_allowed(cls, value: str) -> str:
        normalized = value.strip().upper()
        if normalized not in _INTENT_VALUES:
            raise ValueError(f"intent must be one of {sorted(_INTENT_VALUES)}")
        return normalized

    def to_provider_dict(self) -> dict:
        entities = {
            key: val
            for key, val in self.entities.model_dump().items()
            if val is not None
        }
        return {
            "intent": self.intent,
            "confidence": self.confidence,
            "entities": entities,
        }
