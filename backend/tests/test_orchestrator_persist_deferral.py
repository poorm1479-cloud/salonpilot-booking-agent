"""Session persist deferral and _persist_turn_safe retry behavior."""

from __future__ import annotations

from typing import Any
from unittest.mock import MagicMock, patch

import pytest
from starlette.background import BackgroundTasks

from app.core.actions.booking import BookingAction
from app.core.actions.executor import ActionExecutor
from app.core.conversation.orchestrator import (
    ConversationOrchestrator,
    _STAGES_REQUIRING_SYNC_PERSIST,
)
from app.core.decision_engine.engine import DecisionEngine
from app.core.decision_engine.policy import DecisionPolicy
from app.core.nlu.extractor import NLUExtractor
from app.core.nlu.providers.base import NLUProvider
from app.core.session_manager.context import SessionContext
from app.core.session_manager.manager import SessionManager
from app.core.session_manager.memory_store import MemorySessionStore
from app.core.session_manager.store import TurnLogEntry
from app.schemas.decision import DecisionSummary, DecisionType
from app.schemas.enums.intent import IntentEnum
from app.schemas.enums.stage import StageEnum
from app.schemas.nlu import EntityValue, NluResult
from app.schemas.state import BookingState, CustomerState, StateSnapshot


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
    assert result.turn_meta.stage_after not in _STAGES_REQUIRING_SYNC_PERSIST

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


@pytest.mark.asyncio
async def test_sync_persist_when_stage_requires_next_turn_state() -> None:
    """OFFERING_SERVICES (and peers) must persist before voice gather continues."""
    manager = SessionManager(store=MemorySessionStore())
    context = manager.create_session(tenant_id=None)
    orchestrator = _orchestrator(manager)
    background_tasks = BackgroundTasks()

    merged = context.model_copy(
        update={
            "state": StateSnapshot(
                stage=StageEnum.COLLECTING_SERVICE,
                booking=BookingState(service="haircut"),
                customer=CustomerState(),
                offered_slots=[],
            ),
        },
    )
    decision = DecisionSummary(
        decision_type=DecisionType.ASK_MORE_INFO,
        reason="offer services",
        had_action=False,
        action_command=None,
        response_prompt="Please choose",
        next_stage=StageEnum.OFFERING_SERVICES,
        offered_services=[
            {"id": "1", "name": "Men's Haircut", "price_text": "$30"},
        ],
    )
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={},
        provider_used="mock",
        provider_timing_ms=0.0,
    )

    with patch.object(
        orchestrator,
        "_persist_turn_safe",
        wraps=orchestrator._persist_turn_safe,
    ) as persist:
        result = await orchestrator.execute_decided_turn(
            context.session_id,
            decision,
            channel="voice",
            background_tasks=background_tasks,
            context=context,
            merged_context=merged,
            user_text="haircut",
            nlu_result=nlu,
        )

    assert StageEnum.OFFERING_SERVICES in _STAGES_REQUIRING_SYNC_PERSIST
    assert result.turn_meta.stage_after == StageEnum.OFFERING_SERVICES
    assert result.performance.persist_deferred is False
    persist.assert_called_once()
    kwargs = persist.call_args.kwargs
    assert "turn_log" in kwargs
    turn_log = kwargs["turn_log"]
    assert isinstance(turn_log, TurnLogEntry)
    assert turn_log.user_text == "haircut"
    assert turn_log.assistant_text == "Please choose"
    assert turn_log.intent == IntentEnum.BOOK_APPOINTMENT.value
    assert turn_log.decision_action is None
    assert background_tasks.tasks == []

    reloaded = manager.get_session(context.session_id)
    assert reloaded is not None
    assert reloaded.state.stage == StageEnum.OFFERING_SERVICES
    assert reloaded.state.offered_services


@pytest.mark.asyncio
async def test_handle_turn_persist_receives_turn_log_entry() -> None:
    store = MemorySessionStore()
    manager = SessionManager(store=store)
    context = manager.create_session(tenant_id=None)
    orchestrator = _orchestrator(manager)

    await orchestrator.handle_turn(context.session_id, "I'd like a haircut")

    logs = store._turn_logs[context.session_id]  # noqa: SLF001
    assert len(logs) == 1
    assert logs[0].user_text == "I'd like a haircut"
    assert logs[0].assistant_text
    assert logs[0].intent == IntentEnum.BOOK_APPOINTMENT.value


def test_persist_turn_safe_retries_once_then_succeeds() -> None:
    manager = MagicMock()
    manager.persist_turn.side_effect = [RuntimeError("transient"), None]
    orchestrator = _orchestrator()
    orchestrator._session_manager = manager  # noqa: SLF001

    state = StateSnapshot.model_construct()
    turn_log = TurnLogEntry(user_text="hi", assistant_text="hello")
    orchestrator._persist_turn_safe(
        "session-1",
        state,
        turn_log=turn_log,
    )  # noqa: SLF001

    assert manager.persist_turn.call_count == 2
    for call in manager.persist_turn.call_args_list:
        assert call.kwargs.get("turn_log") is turn_log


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


def test_build_turn_log_sets_empty_entities_to_none() -> None:
    decision = DecisionSummary(
        decision_type=DecisionType.ASK_MORE_INFO,
        reason="ask",
        had_action=False,
        action_command=None,
        response_prompt="Which service?",
    )
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={},
    )
    turn_log = ConversationOrchestrator._build_turn_log(
        user_text="hi",
        assistant_text="Which service?",
        nlu_result=nlu,
        decision=decision,
    )
    assert turn_log.entities is None


def test_build_turn_log_serializes_entities_and_decision_action() -> None:
    from app.schemas.action import ActionCommand
    from app.schemas.enums.action import ActionEnum

    decision = DecisionSummary(
        decision_type=DecisionType.EXECUTE_ACTION,
        reason="search",
        had_action=True,
        action_command=ActionCommand(command_type=ActionEnum.SEARCH_SLOTS),
        response_prompt="I found times",
    )
    nlu = NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=1.0,
        entities={
            "service": EntityValue(
                raw_text="haircut",
                resolved="Haircut",
                confidence=0.9,
            ),
        },
    )
    turn_log = ConversationOrchestrator._build_turn_log(
        user_text="haircut tomorrow",
        assistant_text="I found times",
        nlu_result=nlu,
        decision=decision,
    )
    assert turn_log.decision_action == "SEARCH_SLOTS"
    assert turn_log.entities is not None
    assert turn_log.entities["service"]["resolved"] == "Haircut"
