import inspect
import logging
from typing import Any

from pydantic import ValidationError

logger = logging.getLogger(__name__)

from app.core.nlu.entity.extractor import EntityExtractor
from app.core.nlu.entity.normalizer import EntityNormalizer
from app.db.tenant_timezone_cache import get_cached_tenant_timezone
from app.core.nlu.intent.classifier import IntentClassifier
from app.core.nlu.providers.base import NLUProvider
from app.core.session_manager.context import SessionContext
from app.schemas.nlu import NluResult
from app.schemas.nlu_raw import RawLLMResponse


class NLUExtractor:
    """Main NLU entry point: provider raw output → ``NluResult``."""

    def __init__(
        self,
        provider: NLUProvider,
        intent_classifier: IntentClassifier | None = None,
        entity_extractor: EntityExtractor | None = None,
        entity_normalizer: EntityNormalizer | None = None,
    ) -> None:
        self._provider = provider
        self._intent_classifier = intent_classifier or IntentClassifier()
        self._entity_extractor = entity_extractor or EntityExtractor()
        self._entity_normalizer = entity_normalizer or EntityNormalizer()

    async def extract(self, text: str, context: SessionContext) -> NluResult:
        provider_output = await self._call_provider(text, context)
        provider_used = provider_output.pop("provider_used", None)
        provider_timing_ms = provider_output.pop("provider_timing_ms", None)
        provider_output = self._validate_provider_output(provider_output)
        intent_result = self._intent_classifier.classify(provider_output)
        entity_result = self._entity_extractor.extract(provider_output)
        tenant_timezone = get_cached_tenant_timezone(context.tenant_id)
        entities = self._entity_normalizer.normalize(
            entity_result,
            confidence=intent_result.confidence,
            tenant_timezone=tenant_timezone,
        )
        return NluResult(
            intent=intent_result.intent,
            confidence=intent_result.confidence,
            entities=entities,
            provider_used=provider_used,
            provider_timing_ms=provider_timing_ms,
        )

    async def _call_provider(self, text: str, context: SessionContext) -> dict[str, Any]:
        result = self._provider.extract(text, context)
        if inspect.isawaitable(result):
            return await result
        return result

    @staticmethod
    def _validate_provider_output(provider_output: dict[str, Any]) -> dict[str, Any]:
        try:
            validated = RawLLMResponse.model_validate(provider_output)
        except ValidationError as exc:
            logger.warning(
                "Provider output failed schema validation, falling back to raw intent=%r: %s",
                provider_output.get("intent"),
                exc,
            )
            entities = provider_output.get("entities") or {}
            if not isinstance(entities, dict):
                entities = {}
            return {
                "intent": provider_output.get("intent"),
                "confidence": provider_output.get("confidence", 1.0),
                "entities": entities,
            }
        return validated.to_provider_dict()
