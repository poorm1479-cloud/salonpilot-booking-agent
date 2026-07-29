import logging

import pytest

from app.core.nlu.extractor import NLUExtractor
from app.core.nlu.providers.base import NLUProvider
from app.core.session_manager.context import SessionContext
from app.schemas.enums.intent import IntentEnum


class _MissingIntentProvider(NLUProvider):
    async def extract(self, text: str, context: SessionContext) -> dict:
        del text, context
        return {"entities": {}, "confidence": 0.5}


def test_validate_provider_output_logs_on_schema_failure(caplog: pytest.LogCaptureFixture):
    caplog.set_level(logging.WARNING)
    invalid = {"entities": {}, "confidence": 0.5}

    result = NLUExtractor._validate_provider_output(invalid)

    assert result["intent"] is None
    assert result["confidence"] == pytest.approx(0.5)
    assert any(
        "Provider output failed schema validation" in record.message
        for record in caplog.records
    )


@pytest.mark.asyncio
async def test_extractor_falls_back_when_provider_omits_intent(
    session_context: SessionContext,
    caplog: pytest.LogCaptureFixture,
):
    caplog.set_level(logging.WARNING)
    extractor = NLUExtractor(provider=_MissingIntentProvider())

    nlu = await extractor.extract("hello", session_context)

    assert nlu.intent == IntentEnum.UNKNOWN
    assert any(
        "Provider output failed schema validation" in record.message
        for record in caplog.records
    )
