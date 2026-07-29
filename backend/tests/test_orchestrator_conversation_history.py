"""Conversation history append and trim in orchestrator."""

from __future__ import annotations

from app.core.conversation.orchestrator import ConversationOrchestrator
from app.core.session_manager.manager import SessionManager
from app.core.session_manager.memory_store import MemorySessionStore
from app.schemas.enums.stage import StageEnum
from app.schemas.state import BookingState, CustomerState, StateSnapshot


def _state_with_history(entries: list[dict[str, str]]) -> StateSnapshot:
    return StateSnapshot(
        stage=StageEnum.START,
        booking=BookingState(),
        customer=CustomerState(),
        offered_slots=[],
        conversation_history=entries,
    )


def test_append_conversation_history_trims_oldest_when_over_max() -> None:
    existing = [
        {"role": "user", "text": f"user-{i}"}
        if i % 2 == 0
        else {"role": "assistant", "text": f"bot-{i}"}
        for i in range(8)
    ]
    state = _state_with_history(existing)

    updated = ConversationOrchestrator._append_conversation_history(
        state,
        user_text="new-user",
        assistant_text="new-bot",
    )

    assert len(updated.conversation_history) == 8
    assert updated.conversation_history[0] == {"role": "user", "text": "user-2"}
    assert updated.conversation_history[-2] == {"role": "user", "text": "new-user"}
    assert updated.conversation_history[-1] == {"role": "assistant", "text": "new-bot"}


def test_append_conversation_history_appends_user_then_assistant() -> None:
    state = _state_with_history([])

    updated = ConversationOrchestrator._append_conversation_history(
        state,
        user_text="yes",
        assistant_text="Great, confirmed.",
    )

    assert updated.conversation_history == [
        {"role": "user", "text": "yes"},
        {"role": "assistant", "text": "Great, confirmed."},
    ]


def test_create_session_initializes_empty_conversation_history() -> None:
    manager = SessionManager(store=MemorySessionStore())
    context = manager.create_session()
    assert context.state.conversation_history == []
