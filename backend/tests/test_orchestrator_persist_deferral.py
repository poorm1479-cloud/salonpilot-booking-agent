"""Session persist deferral and _persist_turn_safe retry behavior."""

from __future__ import annotations

from typing import Any
from unittest.mock import MagicMock

import pytest
from starlette.background import BackgroundTasks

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
from app.schemas.enums.stage import StageEnum
from app.schemas.state import StateSnapshot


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


def _orchestrator(manager: SessionManager | None = None) -> ConversationOrchestrator:
    return ConversationOrchestrator(
        session_manager=manager or SessionManager(store=MemorySessionStore()),
        nlu_extractor=NLUExtractor(provider=_StaticMockProvider()),
        decision_engine=DecisionEngine(policy=DecisionPolicy()),
        action_executor=ActionExecutor(booking=MagicMock(spec=BookingAction)),
    )


@pytest.mark.asyncio
async def test_handle_turn_deferred_persist_sets_metrics_and_persists() -> None:
    manager = SessionManager(store=MemorySessionStore())
    context = manager.create_session(tenant_id=None)
    orchestrator = _orchestrator(manager)
    background_tasks = BackgroundTasks()

    result = await orchestrator.handle_turn(
        context.session_id,
        "I'd like a haircut",
        background_tasks=background_tasks,
    )

    assert result.performance.persist_deferred is True
    assert result.performance.persist_ms == 0.0

    await background_tasks()

    reloaded = manager.get_session(context.session_id)
    assert reloaded is not None
    assert reloaded.turn_index == 1
    assert reloaded.state.stage == StageEnum.COLLECTING_SERVICE


@pytest.mark.asyncio
async def test_handle_turn_sync_fallback_persist_deferred_false() -> None:
    manager = SessionManager(store=MemorySessionStore())
    context = manager.create_session(tenant_id=None)
    orchestrator = _orchestrator(manager)

    result = await orchestrator.handle_turn(context.session_id, "I'd like a haircut")

    assert result.performance.persist_deferred is False
    assert result.performance.persist_ms >= 0.0

    reloaded = manager.get_session(context.session_id)
    assert reloaded is not None
    assert reloaded.turn_index == 1


def test_persist_turn_safe_retries_once_then_succeeds() -> None:
    manager = MagicMock()
    manager.persist_turn.side_effect = [RuntimeError("transient"), None]
    orchestrator = _orchestrator()
    orchestrator._session_manager = manager  # noqa: SLF001

    state = StateSnapshot.model_construct()
    orchestrator._persist_turn_safe("session-1", state)  # noqa: SLF001

    assert manager.persist_turn.call_count == 2


def test_persist_turn_safe_double_failure_logs_and_does_not_raise(
    caplog: pytest.LogCaptureFixture,
) -> None:
    manager = MagicMock()
    manager.persist_turn.side_effect = RuntimeError("down")
    orchestrator = _orchestrator()
    orchestrator._session_manager = manager  # noqa: SLF001

    state = StateSnapshot.model_construct()
    with caplog.at_level("ERROR"):
        orchestrator._persist_turn_safe("session-2", state)  # noqa: SLF001

    assert manager.persist_turn.call_count == 2
    assert "persist_turn failed after retry" in caplog.text
