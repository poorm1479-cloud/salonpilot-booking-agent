"""Unit tests for session find-or-create and Twilio helpers."""

from __future__ import annotations

import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.adapters.twilio.pending_decisions import VoiceTurnResultStore, sms_turn_results
from app.auth.twilio_signature import verify_twilio_signature
from app.core.conversation.orchestrator import ConversationOrchestrator
from app.core.session_manager.manager import SessionManager
from app.core.session_manager.memory_store import MemorySessionStore
from app.db.tenant_repository import TenantRepository
from app.dependencies import (
    get_conversation_orchestrator,
    get_session_manager,
    get_tenant_repository,
)
from app.main import app
from app.schemas.decision import DecisionSummary, DecisionType
from app.schemas.enums.channel import ChannelEnum
from app.schemas.enums.intent import IntentEnum
from app.schemas.enums.stage import StageEnum
from app.schemas.message import AssistantMessage, UserInput
from app.schemas.nlu import NluResult
from app.schemas.state import BookingState, CustomerState, StateSnapshot
from app.schemas.turn import PerformanceMetrics, TurnMeta, TurnResult

SMS_TO = "+15550001111"
SMS_FROM = "+15552223333"
MESSAGE_SID = "SM1234567890abcdef"

client = TestClient(app)


@dataclass
class _FakeTenantRepo:
    tenant_id: str
    onboarding_complete: bool = True

    def find_tenant_by_phone_number(self, twilio_number: str) -> str | None:
        if twilio_number == SMS_TO:
            return self.tenant_id
        return None

    def is_onboarding_complete(self, tenant_id: str) -> bool:
        return self.onboarding_complete


def _sms_form(
    *,
    body: str = "I'd like to book a haircut",
    message_sid: str | None = MESSAGE_SID,
) -> dict[str, str]:
    form = {
        "From": SMS_FROM,
        "To": SMS_TO,
        "Body": body,
    }
    if message_sid is not None:
        form["MessageSid"] = message_sid
    return form


def _sms_turn_result(text: str) -> TurnResult:
    return TurnResult(
        turn_meta=TurnMeta(
            trace_id="trace-sms-1",
            session_id="session-sms-1",
            turn_index=0,
            stage_before=StageEnum.START,
            stage_after=StageEnum.COLLECTING_DATE,
            timestamp="2026-08-03T00:00:00Z",
        ),
        user_input=UserInput(raw_text="test", channel=ChannelEnum.SMS),
        nlu=NluResult(
            intent=IntentEnum.BOOK_APPOINTMENT,
            confidence=0.9,
            entities={},
            provider_used="mock",
            provider_timing_ms=1.0,
        ),
        decision=DecisionSummary(
            decision_type=DecisionType.ASK_MORE_INFO,
            reason="need date",
            had_action=False,
            response_prompt=text,
        ),
        action=None,
        state=StateSnapshot(
            stage=StageEnum.COLLECTING_DATE,
            booking=BookingState(service="haircut", date=None, time=None, staff=None),
            customer=CustomerState(phone=SMS_FROM, phone_confirmed=True),
            offered_slots=[],
        ),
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


@pytest.fixture(autouse=True)
def _clear_sms_turn_results() -> None:
    sms_turn_results._entries.clear()
    yield
    sms_turn_results._entries.clear()
    app.dependency_overrides.clear()


def test_find_active_session_returns_recent_match() -> None:
    store = MemorySessionStore()
    manager = SessionManager(store=store)
    tenant_id = str(uuid.uuid4())
    external_id = "+15551234567"

    created = manager.create_session(
        tenant_id,
        channel="sms",
        external_id=external_id,
    )
    found = manager.find_active_session(tenant_id, "sms", external_id)
    assert found is not None
    assert found.session_id == created.session_id


def test_find_active_session_returns_none_when_ended() -> None:
    store = MemorySessionStore()
    manager = SessionManager(store=store)
    tenant_id = str(uuid.uuid4())
    external_id = "+15559876543"

    created = manager.create_session(
        tenant_id,
        channel="sms",
        external_id=external_id,
    )
    store._meta[created.session_id]["ended_at"] = datetime.now(timezone.utc)

    assert manager.find_active_session(tenant_id, "sms", external_id) is None


def test_find_or_create_session_reuses_active_session() -> None:
    store = MemorySessionStore()
    manager = SessionManager(store=store)
    tenant_id = str(uuid.uuid4())
    external_id = "+15551112222"

    first = manager.create_session(tenant_id, channel="sms", external_id=external_id)
    second = manager.find_or_create_session(tenant_id, "sms", external_id)

    assert second.session_id == first.session_id


def test_create_session_defaults_to_web_debug_channel() -> None:
    store = MemorySessionStore()
    manager = SessionManager(store=store)
    tenant_id = str(uuid.uuid4())

    context = manager.create_session(tenant_id)
    meta = store._meta[context.session_id]

    assert meta["channel"] == "web_debug"
    assert meta["external_id"] is None


@pytest.mark.asyncio
async def test_verify_twilio_signature_rejects_invalid_signature() -> None:
    request = MagicMock()
    request.headers = {"X-Twilio-Signature": "bad-signature"}
    request.url.scheme = "https"
    request.url.netloc = "example.com"
    request.url.path = "/twilio/sms"
    request.url.query = ""
    request.form = AsyncMock(
        return_value={"From": "+15550001111", "To": "+15550002222", "Body": "hi"},
    )

    with patch.dict("os.environ", {"TWILIO_AUTH_TOKEN": "test-token"}):
        with patch(
            "app.auth.twilio_signature.RequestValidator.validate",
            return_value=False,
        ):
            with pytest.raises(HTTPException) as exc_info:
                await verify_twilio_signature(request)

    assert exc_info.value.status_code == 403


def test_find_tenant_by_phone_number_returns_tenant_id() -> None:
    client_mock = MagicMock()
    client_mock.table.return_value.select.return_value.eq.return_value.limit.return_value.execute.return_value = MagicMock(
        data=[{"id": "tenant-123"}],
    )
    repo = TenantRepository(client=client_mock)

    assert repo.find_tenant_by_phone_number("+15550009999") == "tenant-123"

    client_mock.table.assert_called_with("tenants")
    client_mock.table.return_value.select.assert_called_with("id")
    client_mock.table.return_value.select.return_value.eq.assert_called_with(
        "twilio_phone_number",
        "+15550009999",
    )


def test_sms_webhook_retry_replays_cached_response_without_rehandle() -> None:
    tenant_id = str(uuid.uuid4())
    manager = SessionManager(store=MemorySessionStore())
    orchestrator = MagicMock(spec=ConversationOrchestrator)
    orchestrator.handle_turn = AsyncMock(
        return_value=_sms_turn_result("What date would you like?"),
    )

    app.dependency_overrides[verify_twilio_signature] = lambda: None
    app.dependency_overrides[get_session_manager] = lambda: manager
    app.dependency_overrides[get_tenant_repository] = lambda: _FakeTenantRepo(tenant_id)
    app.dependency_overrides[get_conversation_orchestrator] = lambda: orchestrator

    first = client.post("/twilio/sms", data=_sms_form())
    second = client.post("/twilio/sms", data=_sms_form())

    assert first.status_code == 200
    assert second.status_code == 200
    assert first.text == second.text
    assert "What date would you like?" in first.text
    orchestrator.handle_turn.assert_awaited_once()


def test_sms_webhook_without_message_sid_skips_cache() -> None:
    tenant_id = str(uuid.uuid4())
    manager = SessionManager(store=MemorySessionStore())
    orchestrator = MagicMock(spec=ConversationOrchestrator)
    orchestrator.handle_turn = AsyncMock(
        return_value=_sms_turn_result("What date would you like?"),
    )

    app.dependency_overrides[verify_twilio_signature] = lambda: None
    app.dependency_overrides[get_session_manager] = lambda: manager
    app.dependency_overrides[get_tenant_repository] = lambda: _FakeTenantRepo(tenant_id)
    app.dependency_overrides[get_conversation_orchestrator] = lambda: orchestrator

    first = client.post("/twilio/sms", data=_sms_form(message_sid=None))
    second = client.post("/twilio/sms", data=_sms_form(message_sid=None))

    assert first.status_code == 200
    assert second.status_code == 200
    assert orchestrator.handle_turn.await_count == 2


def test_sms_turn_result_store_expires() -> None:
    store = VoiceTurnResultStore(ttl_seconds=0.01)
    store.set(MESSAGE_SID, "<Response>cached</Response>")
    assert store.get(MESSAGE_SID) == "<Response>cached</Response>"
    time.sleep(0.02)
    assert store.get(MESSAGE_SID) is None
