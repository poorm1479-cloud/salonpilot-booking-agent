"""Unit tests for in-memory session storage."""

from __future__ import annotations

import uuid

from app.core.session_manager.context import SessionContext
from app.core.session_manager.memory_store import MemorySessionStore
from app.schemas.enums.stage import StageEnum
from app.schemas.state import BookingState, CustomerState, StateSnapshot


def _start_context(session_id: str, *, turn_index: int = 0) -> SessionContext:
    return SessionContext(
        session_id=session_id,
        tenant_id="tenant-a",
        turn_index=turn_index,
        state=StateSnapshot(
            stage=StageEnum.START,
            booking=BookingState(),
            customer=CustomerState(),
            offered_slots=[],
        ),
    )


def test_persist_turn_matches_update_state_then_increment_turn() -> None:
    store = MemorySessionStore()
    session_id = str(uuid.uuid4())

    store.create(_start_context(session_id, turn_index=2))
    new_state = StateSnapshot(
        stage=StageEnum.COLLECTING_SERVICE,
        booking=BookingState(service="Trim"),
        customer=CustomerState(),
        offered_slots=[],
    )

    via_persist = store.persist_turn("tenant-a", session_id, new_state)

    session_id_b = str(uuid.uuid4())
    store.create(_start_context(session_id_b, turn_index=2))
    ctx = store.get(session_id_b)
    assert ctx is not None
    updated = store.update(ctx.model_copy(update={"state": new_state}))
    via_separate = store.update(
        updated.model_copy(update={"turn_index": updated.turn_index + 1}),
    )

    assert via_persist.turn_index == via_separate.turn_index
    assert via_persist.state.model_dump(mode="json") == via_separate.state.model_dump(
        mode="json",
    )
