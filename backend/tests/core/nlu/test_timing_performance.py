import asyncio
from typing import Any

import pytest

from app.core.nlu.extractor import NLUExtractor
from app.core.nlu.providers.base import NLUProvider
from app.core.session_manager.context import SessionContext
from app.schemas.turn import PerformanceMetrics


def test_performance_metrics_accepts_provider_timing_fields():
    metrics = PerformanceMetrics(
        total_ms=1.0,
        session_load_ms=1.0,
        nlu_ms=1.0,
        nlu_provider_used="openai",
        nlu_provider_timing_ms=123.4,
        decision_ms=1.0,
        action_ms=0.0,
        state_update_ms=1.0,
        persist_ms=1.0,
    )
    assert metrics.nlu_provider_timing_ms == pytest.approx(123.4)
    assert metrics.nlu_provider_used == "openai"


class _DelayedMockProvider(NLUProvider):
    def __init__(self, delay_seconds: float, tag: str) -> None:
        self._delay_seconds = delay_seconds
        self._tag = tag

    async def extract(self, text: str, context: SessionContext) -> dict[str, Any]:
        del text, context
        await asyncio.sleep(self._delay_seconds)
        return {
            "intent": "ASK_PRICE",
            "confidence": 0.9,
            "entities": {},
            "provider_used": "mock",
            "provider_timing_ms": self._delay_seconds * 1000.0,
            "_tag": self._tag,
        }


@pytest.mark.asyncio
async def test_concurrent_extract_provider_timing_isolated(session_context: SessionContext):
    slow = _DelayedMockProvider(0.08, "slow")
    fast = _DelayedMockProvider(0.02, "fast")
    slow_extractor = NLUExtractor(provider=slow)
    fast_extractor = NLUExtractor(provider=fast)

    slow_result, fast_result = await asyncio.gather(
        slow_extractor.extract("price?", session_context),
        fast_extractor.extract("price?", session_context),
    )

    assert slow_result.provider_timing_ms == pytest.approx(80.0, rel=0.35)
    assert fast_result.provider_timing_ms == pytest.approx(20.0, rel=0.35)
    assert slow_result.provider_timing_ms != fast_result.provider_timing_ms
