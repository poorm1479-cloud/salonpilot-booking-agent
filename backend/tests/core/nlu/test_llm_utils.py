import json

from app.core.nlu.providers.llm_utils import build_chat_messages
from app.core.session_manager.context import SessionContext
from app.schemas.enums.stage import StageEnum
from app.schemas.state import BookingState, CustomerState, StateSnapshot


def test_build_chat_messages_includes_conversation_history() -> None:
    history = [
        {"role": "assistant", "text": "Which service would you like?"},
        {"role": "user", "text": "haircut"},
    ]
    context = SessionContext(
        session_id="test-session",
        tenant_id=None,
        turn_index=2,
        state=StateSnapshot(
            stage=StageEnum.COLLECTING_DATE,
            booking=BookingState(service="haircut"),
            customer=CustomerState(),
            offered_slots=[],
            conversation_history=history,
        ),
    )

    messages = build_chat_messages("tomorrow", context)
    assert messages[0]["role"] == "system"
    assert messages[1]["role"] == "user"

    payload = json.loads(messages[1]["content"])
    assert payload["user_message"] == "tomorrow"
    assert payload["conversation_history"] == history
    assert payload["session"]["turn_index"] == 2


def test_build_chat_messages_empty_conversation_history() -> None:
    context = SessionContext(
        session_id="test-session",
        tenant_id=None,
        turn_index=0,
        state=StateSnapshot(
            stage=StageEnum.START,
            booking=BookingState(),
            customer=CustomerState(),
            offered_slots=[],
        ),
    )

    payload = json.loads(build_chat_messages("hi", context)[1]["content"])
    assert payload["conversation_history"] == []
