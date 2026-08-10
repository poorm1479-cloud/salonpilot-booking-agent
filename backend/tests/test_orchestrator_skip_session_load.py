"""Tests for execute_decided_turn session-load short-circuit."""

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
from app.schemas.decision import DecisionSummary, DecisionType
from app.schemas.enums.intent import IntentEnum
from app.schemas.enums.stage import StageEnum
from app.schemas.nlu import NluResult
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


def _orchestrator(manager: SessionManager) -> ConversationOrchestrator:
    return ConversationOrchestrator(
        session_manager=manager,
        nlu_extractor=NLUExtractor(provider=_StaticMockProvider()),
        decision_engine=DecisionEngine(policy=DecisionPolicy()),
        action_executor=ActionExecutor(booking=MagicMock(spec=BookingAction)),
    )


def _nlu() -> NluResult:
    return NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=0.9,
        entities={},
        provider_used="mock",
        provider_timing_ms=1.0,
    )


@pytest.mark.asyncio
async def test_execute_decided_turn_skips_load_when_context_and_merged_provided() -> None:
    manager = SessionManager(store=MemorySessionStore())
    context = manager.create_session(tenant_id="tenant-1")
    manager.get_session = MagicMock(wraps=manager.get_session)
    orchestrator = _orchestrator(manager)

    decision = DecisionSummary(
        decision_type=DecisionType.ASK_MORE_INFO,
        reason="need date",
        had_action=False,
        response_prompt="What date works for you?",
        next_stage=StageEnum.COLLECTING_DATE,
    )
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

    result = await orchestrator.execute_decided_turn(
        context.session_id,
        decision,
        "voice",
        user_text="I'd like a haircut",
        nlu_result=_nlu(),
        context=context,
        merged_context=merged,
    )

    manager.get_session.assert_not_called()
    assert result.message.text == "What date works for you?"
    assert result.turn_meta.stage_before == context.state.stage


@pytest.mark.asyncio
async def test_execute_decided_turn_loads_context_when_only_merged_provided() -> None:
    manager = SessionManager(store=MemorySessionStore())
    context = manager.create_session(tenant_id="tenant-1")
    manager.get_session = MagicMock(wraps=manager.get_session)
    orchestrator = _orchestrator(manager)

    decision = DecisionSummary(
        decision_type=DecisionType.ASK_MORE_INFO,
        reason="need date",
        had_action=False,
        response_prompt="What date works for you?",
    )

    result = await orchestrator.execute_decided_turn(
        context.session_id,
        decision,
        "voice",
        user_text="I'd like a haircut",
        nlu_result=_nlu(),
        merged_context=context,
    )

    manager.get_session.assert_called_once_with(context.session_id)
    assert result.message.text == "What date works for you?"
