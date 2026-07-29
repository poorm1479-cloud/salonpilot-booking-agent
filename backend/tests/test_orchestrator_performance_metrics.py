"""Regression guard: turn performance fields should account for total_ms."""

from __future__ import annotations

from typing import Any
from unittest.mock import MagicMock

import pytest

from app.core.actions.booking import BookingAction
from app.core.actions.executor import ActionExecutor
from app.core.conversation.orchestrator import ConversationOrchestrator
from app.core.decision_engine.engine import DecisionEngine
from app.core.decision_engine.policy import DecisionPolicy
from app.core.nlu.extractor import NLUExtractor
from app.core.nlu.providers.base import NLUProvider
from app.core.session_manager.context import SessionContext
from app.core.session_manager.manager import SessionManager
from app.core.session_manager.memory_store import MemorySessionStore
from app.schemas.turn import PerformanceMetrics


class _StaticMockProvider(NLUProvider):
    async def extract(self, text: str, context: SessionContext) -> dict[str, Any]:
        del text, context
        return {
            "intent": "BOOK_APPOINTMENT",
            "confidence": 0.95,
            "entities": {},
            "provider_used": "mock",
            "provider_timing_ms": 0.0,
        }


def _reported_phase_sum(performance: PerformanceMetrics) -> float:
    return (
        performance.session_load_ms
        + performance.nlu_ms
        + performance.decision_ms
        + performance.action_ms
        + performance.state_update_ms
        + performance.persist_ms
    )


@pytest.mark.asyncio
async def test_handle_turn_total_ms_covers_reported_phases() -> None:
    manager = SessionManager(store=MemorySessionStore())
    context = manager.create_session(tenant_id=None)
    orchestrator = ConversationOrchestrator(
        session_manager=manager,
        nlu_extractor=NLUExtractor(provider=_StaticMockProvider()),
        decision_engine=DecisionEngine(policy=DecisionPolicy()),
        action_executor=ActionExecutor(booking=MagicMock(spec=BookingAction)),
    )

    result = await orchestrator.handle_turn(context.session_id, "I'd like a haircut")

    reported = _reported_phase_sum(result.performance)
    assert result.performance.total_ms >= reported - 20.0
    assert result.performance.total_ms <= reported + 20.0
