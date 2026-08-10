"""Tests for Twilio Voice webhook and TwiML mapping."""

from __future__ import annotations

import time
import uuid
from dataclasses import dataclass
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi.testclient import TestClient

from app.adapters.twilio.mapper import (
    GATHER_TIMEOUT_SECONDS,
    NO_INPUT_PRESENCE_PROMPT,
    NO_INPUT_PROMPT,
    PROCESSING_MESSAGE,
    SENTENCE_BREAK_TIME,
    VOICE_NAME,
    greeting_twiml,
    no_input_twiml,
    processing_twiml,
    turn_result_to_twiml,
    _to_ssml,
)
from app.adapters.twilio.gather_retry import gather_retry_store
from app.adapters.twilio.pending_decisions import (
    VoiceTurnResultStore,
    pending_decisions,
    voice_turn_results,
)
from app.adapters.twilio.webhook import MAX_NO_INPUT_RETRIES
from app.auth.twilio_signature import verify_twilio_signature
from app.core.conversation.orchestrator import ConversationOrchestrator, _DecidedTurn
from app.core.session_manager.context import SessionContext
from app.core.session_manager.manager import SessionManager
from app.core.session_manager.memory_store import MemorySessionStore
from app.dependencies import (
    get_conversation_orchestrator,
    get_session_manager,
    get_tenant_repository,
)
from app.main import app
from app.schemas.action import ActionCommand
from app.schemas.decision import DecisionSummary, DecisionType
from app.schemas.enums.action import ActionEnum
from app.schemas.enums.intent import IntentEnum
from app.schemas.enums.stage import StageEnum
from app.schemas.enums.channel import ChannelEnum
from app.schemas.message import AssistantMessage, UserInput
from app.schemas.nlu import EntityValue, NluResult
from app.schemas.state import BookingState, CustomerState, StateSnapshot
from app.schemas.turn import PerformanceMetrics, TurnMeta, TurnResult
from tests.api.test_web_debug import (
    MEMBER_USER,
    TENANT_ID,
    _auth_headers,
    _create_authenticated_session,
)

client = TestClient(app)

TWILIO_TO = "+15550001111"
TWILIO_FROM = "+15552223333"
CALL_SID = "CA1234567890abcdef"


@dataclass
class _FakeTenantRepo:
    tenant_id: str
    transfer_phone: str | None = None
    onboarding_complete: bool = True

    def find_tenant_by_phone_number(self, twilio_number: str) -> str | None:
        if twilio_number == TWILIO_TO:
            return self.tenant_id
        return None

    def get_transfer_phone_number(self, tenant_id: str) -> str | None:
        if tenant_id == self.tenant_id:
            return self.transfer_phone
        return None

    def is_onboarding_complete(self, tenant_id: str) -> bool:
        return self.onboarding_complete


def _voice_form(
    *,
    call_sid: str = CALL_SID,
    speech: str | None = "I'd like to book a haircut",
) -> dict[str, str]:
    form = {
        "CallSid": call_sid,
        "From": TWILIO_FROM,
        "To": TWILIO_TO,
    }
    if speech is not None:
        form["SpeechResult"] = speech
    return form


def _bypass_twilio_signature() -> None:
    app.dependency_overrides[verify_twilio_signature] = lambda: None


def _override_session_manager() -> SessionManager:
    manager = SessionManager(store=MemorySessionStore())
    app.dependency_overrides[get_session_manager] = lambda: manager
    return manager


def _nlu_result() -> NluResult:
    return NluResult(
        intent=IntentEnum.BOOK_APPOINTMENT,
        confidence=0.9,
        entities={"service": EntityValue(raw_text="haircut", confidence=0.9)},
        provider_used="mock",
        provider_timing_ms=1.0,
    )


def _state(stage: StageEnum = StageEnum.COLLECTING_DATE) -> StateSnapshot:
    return StateSnapshot(
        stage=stage,
        booking=BookingState(service="haircut", date=None, time=None, staff=None),
        customer=CustomerState(phone=TWILIO_FROM, phone_confirmed=True),
        offered_slots=[],
    )


def _turn_result(
    text: str,
    *,
    stage: StageEnum = StageEnum.COLLECTING_DATE,
) -> TurnResult:
    state = _state(stage)
    return TurnResult(
        turn_meta=TurnMeta(
            trace_id="trace-1",
            session_id="session-1",
            turn_index=0,
            stage_before=StageEnum.START,
            stage_after=stage,
            timestamp="2026-08-03T00:00:00Z",
        ),
        user_input=UserInput(raw_text="test", channel=ChannelEnum.VOICE),
        nlu=_nlu_result(),
        decision=DecisionSummary(
            decision_type=DecisionType.ASK_MORE_INFO,
            reason="need date",
            had_action=False,
            response_prompt=text,
        ),
        action=None,
        state=state,
        message=AssistantMessage(role="assistant", text=text),
        performance=PerformanceMetrics(
            total_ms=1.0,
            session_load_ms=1.0,
            nlu_ms=1.0,
            decision_ms=1.0,
            action_ms=0.0,
            state_update_ms=1.0,
            persist_ms=0.0,
        ),
    )


def _decided_turn(
    context: SessionContext,
    *,
    with_action: bool = False,
) -> _DecidedTurn:
    decision = DecisionSummary(
        decision_type=DecisionType.EXECUTE_ACTION if with_action else DecisionType.ASK_MORE_INFO,
        reason="test",
        had_action=with_action,
        response_prompt="What date would you like to visit?",
        action_command=(
            ActionCommand(command_type=ActionEnum.SEARCH_SLOTS)
            if with_action
            else None
        ),
    )
    return _DecidedTurn(
        context=context,
        merged_context=context,
        user_text="I'd like to book a haircut",
        nlu_result=_nlu_result(),
        decision=decision,
        session_load_ms=1.0,
        nlu_ms=1.0,
        decision_ms=1.0,
        decide_started=0.0,
    )


@pytest.fixture(autouse=True)
def _clear_voice_state() -> None:
    pending_decisions._entries.clear()
    voice_turn_results._entries.clear()
    gather_retry_store._entries.clear()
    yield
    pending_decisions._entries.clear()
    voice_turn_results._entries.clear()
    gather_retry_store._entries.clear()
    app.dependency_overrides.clear()


def test_voice_signature_rejected_without_override() -> None:
    response = client.post(
        "/twilio/voice",
        data=_voice_form(speech=None),
    )
    assert response.status_code in (403, 500)


def test_voice_start_returns_greeting_and_gather() -> None:
    tenant_id = str(uuid.uuid4())
    _bypass_twilio_signature()
    _override_session_manager()
    app.dependency_overrides[get_tenant_repository] = lambda: _FakeTenantRepo(tenant_id)

    response = client.post("/twilio/voice", data=_voice_form(speech=None))

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/xml")
    body = response.text
    assert "<Gather" in body
    assert 'input="speech"' in body
    assert "/twilio/voice/gather" in body
    assert "Thanks for calling" in body
    assert "book, change, or cancel" in body


def test_voice_gather_without_action_returns_direct_response() -> None:
    tenant_id = str(uuid.uuid4())
    manager = _override_session_manager()
    context = manager.find_or_create_session(
        tenant_id,
        channel="voice",
        external_id=CALL_SID,
        initial_customer={"phone": TWILIO_FROM, "phone_confirmed": True},
    )

    decided = _decided_turn(context, with_action=False)
    orchestrator = MagicMock(spec=ConversationOrchestrator)
    orchestrator.prepare_decided_turn = AsyncMock(return_value=decided)
    orchestrator.execute_decided_turn = AsyncMock(
        return_value=_turn_result("What date would you like to visit?"),
    )
    app.dependency_overrides[get_conversation_orchestrator] = lambda: orchestrator
    app.dependency_overrides[get_tenant_repository] = lambda: _FakeTenantRepo(tenant_id)
    _bypass_twilio_signature()

    response = client.post("/twilio/voice/gather", data=_voice_form())

    assert response.status_code == 200
    body = response.text
    assert "What date would you like to visit?" in body
    assert "<Gather" in body
    assert "/twilio/voice/process" not in body
    orchestrator.execute_decided_turn.assert_awaited_once()


def test_voice_gather_with_action_returns_processing_redirect() -> None:
    tenant_id = str(uuid.uuid4())
    manager = _override_session_manager()
    context = manager.find_or_create_session(
        tenant_id,
        channel="voice",
        external_id=CALL_SID,
    )

    decided = _decided_turn(context, with_action=True)
    orchestrator = MagicMock(spec=ConversationOrchestrator)
    orchestrator.prepare_decided_turn = AsyncMock(return_value=decided)
    orchestrator.execute_decided_turn = AsyncMock()
    app.dependency_overrides[get_conversation_orchestrator] = lambda: orchestrator
    app.dependency_overrides[get_tenant_repository] = lambda: _FakeTenantRepo(tenant_id)
    _bypass_twilio_signature()

    response = client.post("/twilio/voice/gather", data=_voice_form())

    assert response.status_code == 200
    body = response.text
    assert PROCESSING_MESSAGE in body
    assert "/twilio/voice/process" in body
    orchestrator.execute_decided_turn.assert_not_called()
    assert pending_decisions.pop(context.session_id) is not None


def test_voice_process_without_pending_returns_error_twiml() -> None:
    tenant_id = str(uuid.uuid4())
    _override_session_manager().find_or_create_session(
        tenant_id,
        channel="voice",
        external_id=CALL_SID,
    )
    app.dependency_overrides[get_tenant_repository] = lambda: _FakeTenantRepo(tenant_id)
    _bypass_twilio_signature()

    response = client.post("/twilio/voice/process", data=_voice_form(speech=None))

    assert response.status_code == 200
    assert "<Hangup" in response.text
    assert "couldn't find your pending request" in response.text


def test_voice_process_executes_pending_decision() -> None:
    tenant_id = str(uuid.uuid4())
    manager = _override_session_manager()
    context = manager.find_or_create_session(
        tenant_id,
        channel="voice",
        external_id=CALL_SID,
    )
    decided = _decided_turn(context, with_action=True)
    pending_decisions.put(
        context.session_id,
        decision=decided.decision,
        channel="voice",
        user_text=decided.user_text,
        nlu_result=decided.nlu_result,
        context=decided.context,
        merged_context=decided.merged_context,
    )

    orchestrator = MagicMock(spec=ConversationOrchestrator)
    orchestrator.execute_decided_turn = AsyncMock(
        return_value=_turn_result("2 PM is available."),
    )
    app.dependency_overrides[get_conversation_orchestrator] = lambda: orchestrator
    app.dependency_overrides[get_tenant_repository] = lambda: _FakeTenantRepo(tenant_id)
    _bypass_twilio_signature()

    response = client.post("/twilio/voice/process", data=_voice_form(speech=None))

    assert response.status_code == 200
    assert "2 PM is available." in response.text
    orchestrator.execute_decided_turn.assert_awaited_once()


def test_voice_process_retry_replays_cached_twiml_without_reexecute() -> None:
    tenant_id = str(uuid.uuid4())
    manager = _override_session_manager()
    context = manager.find_or_create_session(
        tenant_id,
        channel="voice",
        external_id=CALL_SID,
    )

    decided = _decided_turn(context, with_action=True)
    orchestrator = MagicMock(spec=ConversationOrchestrator)
    orchestrator.prepare_decided_turn = AsyncMock(return_value=decided)
    orchestrator.execute_decided_turn = AsyncMock(
        return_value=_turn_result("Your appointment is booked."),
    )
    app.dependency_overrides[get_conversation_orchestrator] = lambda: orchestrator
    app.dependency_overrides[get_tenant_repository] = lambda: _FakeTenantRepo(tenant_id)
    _bypass_twilio_signature()

    gather = client.post("/twilio/voice/gather", data=_voice_form())
    assert gather.status_code == 200
    assert PROCESSING_MESSAGE in gather.text

    first = client.post("/twilio/voice/process", data=_voice_form(speech=None))
    second = client.post("/twilio/voice/process", data=_voice_form(speech=None))

    assert first.status_code == 200
    assert second.status_code == 200
    assert first.text == second.text
    assert "Your appointment is booked." in first.text
    orchestrator.execute_decided_turn.assert_awaited_once()


def test_voice_process_second_action_turn_does_not_replay_first_cache() -> None:
    """Regression: cache must not shadow a new pending decision on later turns."""
    tenant_id = str(uuid.uuid4())
    manager = _override_session_manager()
    context = manager.find_or_create_session(
        tenant_id,
        channel="voice",
        external_id=CALL_SID,
    )

    first_decided = _decided_turn(context, with_action=True)
    second_decided = _decided_turn(context, with_action=True)
    orchestrator = MagicMock(spec=ConversationOrchestrator)
    orchestrator.prepare_decided_turn = AsyncMock(
        side_effect=[first_decided, second_decided],
    )
    orchestrator.execute_decided_turn = AsyncMock(
        side_effect=[
            _turn_result("Which service would you like to book?"),
            _turn_result(
                "We're closed that day — would you like to try a different date, "
                "or should I recommend one?"
            ),
        ],
    )
    app.dependency_overrides[get_conversation_orchestrator] = lambda: orchestrator
    app.dependency_overrides[get_tenant_repository] = lambda: _FakeTenantRepo(tenant_id)
    _bypass_twilio_signature()

    assert client.post("/twilio/voice/gather", data=_voice_form()).status_code == 200
    first = client.post("/twilio/voice/process", data=_voice_form(speech=None))
    assert "Which service would you like to book?" in first.text

    assert client.post("/twilio/voice/gather", data=_voice_form()).status_code == 200
    second = client.post("/twilio/voice/process", data=_voice_form(speech=None))
    assert "We're closed that day" in second.text
    assert "Which service would you like to book?" not in second.text
    assert orchestrator.execute_decided_turn.await_count == 2


def test_voice_turn_result_store_expires() -> None:
    store = VoiceTurnResultStore(ttl_seconds=0.01)
    store.set("session-1", "<Response>ok</Response>")
    assert store.get("session-1") == "<Response>ok</Response>"
    time.sleep(0.02)
    assert store.get("session-1") is None


def test_voice_gather_no_speech_reprompts_then_hangup() -> None:
    tenant_id = str(uuid.uuid4())
    _override_session_manager().find_or_create_session(
        tenant_id,
        channel="voice",
        external_id=CALL_SID,
    )
    app.dependency_overrides[get_tenant_repository] = lambda: _FakeTenantRepo(tenant_id)
    _bypass_twilio_signature()
    gather_retry_store.reset(CALL_SID)

    first = client.post(
        "/twilio/voice/gather",
        data=_voice_form(speech=""),
    )
    assert NO_INPUT_PROMPT in first.text
    assert "<Gather" in first.text
    assert f'timeout="{GATHER_TIMEOUT_SECONDS}"' in first.text

    second = client.post(
        "/twilio/voice/gather",
        data=_voice_form(speech=""),
    )
    assert NO_INPUT_PRESENCE_PROMPT in second.text
    assert "<Gather" in second.text

    third = client.post(
        "/twilio/voice/gather",
        data=_voice_form(speech=""),
    )
    assert "<Hangup" in third.text
    assert "I haven't heard back from you" in third.text
    assert "Feel free to call again anytime" in third.text


def test_mapper_completed_cancelled_hangup() -> None:
    for stage in (StageEnum.COMPLETED, StageEnum.CANCELLED):
        twiml = turn_result_to_twiml(
            _turn_result("Your booking is complete.", stage=stage),
        )
        assert "<Hangup" in twiml
        assert "just give us a call" in twiml
        assert f'voice="{VOICE_NAME}"' in twiml


def test_mapper_transferred_dials_or_apologizes() -> None:
    with_dial = turn_result_to_twiml(
        _turn_result("Connecting you now.", stage=StageEnum.TRANSFERRED),
        transfer_phone_number="+15559998888",
    )
    assert "<Dial" in with_dial
    assert "+15559998888" in with_dial
    assert f'voice="{VOICE_NAME}"' in with_dial

    without_dial = turn_result_to_twiml(
        _turn_result("Transferring you.", stage=StageEnum.TRANSFERRED),
        transfer_phone_number=None,
    )
    assert "<Hangup" in without_dial
    assert "can't connect you to a staff member" in without_dial
    assert f'voice="{VOICE_NAME}"' in without_dial


def test_mapper_continues_conversation_with_gather() -> None:
    twiml = turn_result_to_twiml(_turn_result("What date works for you?"))
    assert "<Gather" in twiml
    assert "What date works for you?" in twiml
    assert f'timeout="{GATHER_TIMEOUT_SECONDS}"' in twiml
    assert 'actionOnEmptyResult="true"' in twiml
    assert f'voice="{VOICE_NAME}"' in twiml
    assert "<Hangup" not in twiml


def test_to_ssml_inserts_breaks_and_escapes_ampersand() -> None:
    ssml = _to_ssml("Ready to book Cut & Style. Just say yes or no.")
    assert f'<break time="{SENTENCE_BREAK_TIME}"/>' in ssml
    assert "Cut &amp; Style." in ssml
    assert "<speak>" not in ssml
    assert "&lt;break" not in ssml


def test_mapper_say_emits_real_break_elements_not_escaped_tags() -> None:
    twiml = turn_result_to_twiml(
        _turn_result("Ready to book Cut & Style. Just say yes or no.")
    )
    assert f'<break time="{SENTENCE_BREAK_TIME}"' in twiml
    assert "&lt;break" not in twiml
    assert "Cut &amp; Style." in twiml
    assert "Just say yes or no." in twiml
    assert "<speak>" not in twiml


def test_processing_twiml_contains_redirect() -> None:
    twiml = processing_twiml()
    assert PROCESSING_MESSAGE in twiml
    assert "/twilio/voice/process" in twiml
    assert f'voice="{VOICE_NAME}"' in twiml


def test_greeting_twiml_contains_gather() -> None:
    twiml = greeting_twiml("Hello")
    assert "Hello" in twiml
    assert "<Gather" in twiml
    assert f'timeout="{GATHER_TIMEOUT_SECONDS}"' in twiml
    assert 'actionOnEmptyResult="true"' in twiml
    assert f'voice="{VOICE_NAME}"' in twiml
    assert GATHER_TIMEOUT_SECONDS == 8
    assert MAX_NO_INPUT_RETRIES == 2


def test_no_input_twiml_retry_limit() -> None:
    first = no_input_twiml(1)
    second = no_input_twiml(2)
    hangup = no_input_twiml(3)

    assert "<Gather" in first
    assert NO_INPUT_PROMPT in first
    assert NO_INPUT_PRESENCE_PROMPT not in first
    assert f'timeout="{GATHER_TIMEOUT_SECONDS}"' in first
    assert 'actionOnEmptyResult="true"' in first
    assert f'voice="{VOICE_NAME}"' in first

    assert "<Gather" in second
    assert NO_INPUT_PRESENCE_PROMPT in second
    assert 'actionOnEmptyResult="true"' in second
    assert f'voice="{VOICE_NAME}"' in second

    assert "<Hangup" in hangup
    assert "I haven't heard back from you" in hangup
    assert "Feel free to call again anytime" in hangup
    assert "<Gather" not in hangup
    assert f'voice="{VOICE_NAME}"' in hangup
    assert f'<break time="{SENTENCE_BREAK_TIME}"' in hangup

def test_no_input_twiml_respects_max_retries_override() -> None:
    assert "<Gather" in no_input_twiml(2, max_retries=2)
    assert "<Hangup" in no_input_twiml(3, max_retries=2)
    assert "<Gather" in no_input_twiml(3, max_retries=3)
    assert "<Hangup" in no_input_twiml(4, max_retries=3)


def test_web_debug_still_works_after_orchestrator_split() -> None:
    fake_repo = type(
        "Repo",
        (),
        {
            "is_tenant_member": lambda self, auth_user_id, tenant_id: (
                auth_user_id == MEMBER_USER and tenant_id == TENANT_ID
            ),
            "is_onboarding_complete": lambda self, tenant_id: True,
        },
    )()
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo

    session_id = _create_authenticated_session(MEMBER_USER)
    app.dependency_overrides[get_tenant_repository] = lambda: fake_repo
    response = client.post(
        "/debug/turn",
        json={"session_id": session_id, "text": "I'd like to book a haircut"},
        headers=_auth_headers(MEMBER_USER),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["turn_meta"]["session_id"] == session_id
    assert body["performance"]["persist_deferred"] is True
