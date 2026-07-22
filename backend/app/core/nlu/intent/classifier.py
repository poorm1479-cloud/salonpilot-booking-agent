from typing import Any

from app.schemas.enums.intent import IntentEnum
from app.schemas.nlu import IntentResult


class IntentClassifier:
    """Maps the already-validated provider intent string to ``IntentResult``."""

    def classify(self, provider_output: dict[str, Any]) -> IntentResult:
        raw_intent = provider_output.get("intent")
        confidence_raw = provider_output.get("confidence", 1.0)
        confidence = float(confidence_raw) if confidence_raw is not None else 1.0

        if raw_intent is None:
            return IntentResult(intent=IntentEnum.UNKNOWN, confidence=confidence)

        try:
            intent = IntentEnum(str(raw_intent))
        except ValueError:
            intent = IntentEnum.UNKNOWN

        return IntentResult(intent=intent, confidence=confidence)
