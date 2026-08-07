"""In-memory caches for Twilio voice/SMS turns spanning webhook retries."""

from __future__ import annotations

import time
from dataclasses import dataclass

from app.core.session_manager.context import SessionContext
from app.schemas.decision import DecisionSummary
from app.schemas.nlu import NluResult

# TODO: Replace with Redis or DB when running multiple server instances;
# this in-memory store does not survive restarts or share state across workers.

_DEFAULT_TTL_SECONDS = 60.0


@dataclass(frozen=True)
class PendingDecision:
    decision: DecisionSummary
    channel: str
    user_text: str
    nlu_result: NluResult
    context: SessionContext
    merged_context: SessionContext
    expires_at: float


class PendingDecisionStore:
    def __init__(self, ttl_seconds: float = _DEFAULT_TTL_SECONDS) -> None:
        self._ttl_seconds = ttl_seconds
        self._entries: dict[str, PendingDecision] = {}

    def put(
        self,
        session_id: str,
        *,
        decision: DecisionSummary,
        channel: str,
        user_text: str,
        nlu_result: NluResult,
        context: SessionContext,
        merged_context: SessionContext,
    ) -> None:
        self._purge_expired()
        self._entries[session_id] = PendingDecision(
            decision=decision,
            channel=channel,
            user_text=user_text,
            nlu_result=nlu_result,
            context=context,
            merged_context=merged_context,
            expires_at=time.monotonic() + self._ttl_seconds,
        )

    def pop(self, session_id: str) -> PendingDecision | None:
        self._purge_expired()
        entry = self._entries.pop(session_id, None)
        if entry is None:
            return None
        if entry.expires_at <= time.monotonic():
            return None
        return entry

    def _purge_expired(self) -> None:
        now = time.monotonic()
        expired = [
            session_id
            for session_id, entry in self._entries.items()
            if entry.expires_at <= now
        ]
        for session_id in expired:
            del self._entries[session_id]


pending_decisions = PendingDecisionStore()


_RESULT_TTL_SECONDS = 300.0
_SMS_RESULT_TTL_SECONDS = 600.0


@dataclass(frozen=True)
class _CachedTwiml:
    twiml: str
    expires_at: float


class VoiceTurnResultStore:
    """Cache final TwiML after execute_decided_turn so Twilio webhook
    retries replay the same response instead of re-running the action.
    """

    def __init__(self, ttl_seconds: float = _RESULT_TTL_SECONDS) -> None:
        self._ttl_seconds = ttl_seconds
        self._entries: dict[str, _CachedTwiml] = {}

    def get(self, session_id: str) -> str | None:
        self._purge_expired()
        entry = self._entries.get(session_id)
        if entry is None:
            return None
        if entry.expires_at <= time.monotonic():
            del self._entries[session_id]
            return None
        return entry.twiml

    def set(self, session_id: str, twiml: str) -> None:
        self._purge_expired()
        self._entries[session_id] = _CachedTwiml(
            twiml=twiml,
            expires_at=time.monotonic() + self._ttl_seconds,
        )

    def _purge_expired(self) -> None:
        now = time.monotonic()
        expired = [
            key
            for key, entry in self._entries.items()
            if entry.expires_at <= now
        ]
        for key in expired:
            del self._entries[key]


voice_turn_results = VoiceTurnResultStore()
sms_turn_results = VoiceTurnResultStore(ttl_seconds=_SMS_RESULT_TTL_SECONDS)
