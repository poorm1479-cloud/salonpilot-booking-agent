"""Unit tests for SupabaseSessionStore.persist_turn RPC payload."""

from __future__ import annotations

from unittest.mock import MagicMock

from app.core.session_manager.store import TurnLogEntry
from app.core.session_manager.supabase_store import SupabaseSessionStore
from app.schemas.enums.stage import StageEnum
from app.schemas.state import BookingState, CustomerState, StateSnapshot


def test_persist_turn_rpc_payload_includes_turn_log_fields() -> None:
    client = MagicMock()
    rpc_builder = MagicMock()
    rpc_builder.execute.return_value = MagicMock(data=4)
    client.rpc.return_value = rpc_builder
    store = SupabaseSessionStore(client)

    state = StateSnapshot(
        stage=StageEnum.COLLECTING_DATE,
        booking=BookingState(service="Haircut"),
        customer=CustomerState(),
        offered_slots=[],
    )
    turn_log = TurnLogEntry(
        user_text="Haircut tomorrow",
        assistant_text="What time works?",
        intent="BOOK_APPOINTMENT",
        entities={
            "service": {
                "raw_text": "Haircut",
                "resolved": "Haircut",
                "confidence": 0.9,
            }
        },
        decision_action="SEARCH_SLOTS",
    )

    result = store.persist_turn(
        "tenant-1",
        "session-1",
        state,
        turn_log=turn_log,
    )

    assert result.turn_index == 4
    client.rpc.assert_called_once()
    assert client.rpc.call_args.args[0] == "persist_turn"
    payload = client.rpc.call_args.args[1]
    assert payload["p_conversation_id"] == "session-1"
    assert payload["p_tenant_id"] == "tenant-1"
    assert payload["p_stage"] == StageEnum.COLLECTING_DATE.value
    assert payload["p_user_text"] == "Haircut tomorrow"
    assert payload["p_assistant_text"] == "What time works?"
    assert payload["p_intent"] == "BOOK_APPOINTMENT"
    assert payload["p_entities"] == turn_log.entities
    assert payload["p_decision_action"] == "SEARCH_SLOTS"


def test_persist_turn_without_turn_log_sends_empty_texts() -> None:
    client = MagicMock()
    rpc_builder = MagicMock()
    rpc_builder.execute.return_value = MagicMock(data=1)
    client.rpc.return_value = rpc_builder
    store = SupabaseSessionStore(client)

    state = StateSnapshot(
        stage=StageEnum.START,
        booking=BookingState(),
        customer=CustomerState(),
        offered_slots=[],
    )
    store.persist_turn("tenant-1", "session-1", state)

    payload = client.rpc.call_args.args[1]
    assert payload["p_user_text"] == ""
    assert payload["p_assistant_text"] == ""
    assert payload["p_intent"] is None
    assert payload["p_entities"] is None
    assert payload["p_decision_action"] is None
