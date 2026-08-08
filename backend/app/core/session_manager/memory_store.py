from datetime import datetime, timezone

from app.core.session_manager.context import SessionContext
from app.core.session_manager.store import SessionStore, TurnLogEntry
from app.schemas.state import StateSnapshot


class MemorySessionStore(SessionStore):
    def __init__(self) -> None:
        self._sessions: dict[str, SessionContext] = {}
        self._meta: dict[str, dict[str, object]] = {}
        # Optional in-memory turn logs for debug/tests (not durable).
        self._turn_logs: dict[str, list[TurnLogEntry]] = {}

    def create(
        self,
        context: SessionContext,
        *,
        channel: str = "web_debug",
        external_id: str | None = None,
    ) -> SessionContext:
        self._sessions[context.session_id] = context
        self._meta[context.session_id] = {
            "tenant_id": context.tenant_id,
            "channel": channel,
            "external_id": external_id,
            "updated_at": datetime.now(timezone.utc),
            "ended_at": None,
        }
        self._turn_logs[context.session_id] = []
        return context

    def find_active_session(
        self,
        tenant_id: str,
        channel: str,
        external_id: str,
    ) -> SessionContext | None:
        best_session_id: str | None = None
        best_updated_at: datetime | None = None

        for session_id, meta in self._meta.items():
            if meta.get("tenant_id") != tenant_id:
                continue
            if meta.get("channel") != channel:
                continue
            if meta.get("external_id") != external_id:
                continue
            if meta.get("ended_at") is not None:
                continue
            updated_at = meta.get("updated_at")
            if not isinstance(updated_at, datetime):
                continue
            if best_updated_at is None or updated_at > best_updated_at:
                best_session_id = session_id
                best_updated_at = updated_at

        if best_session_id is None:
            return None
        return self._sessions.get(best_session_id)

    def get(self, session_id: str) -> SessionContext | None:
        return self._sessions.get(session_id)

    def update(self, context: SessionContext) -> SessionContext:
        self._sessions[context.session_id] = context
        if context.session_id in self._meta:
            self._meta[context.session_id]["updated_at"] = datetime.now(timezone.utc)
        return context

    def persist_turn(
        self,
        tenant_id: str | None,
        session_id: str,
        state: StateSnapshot,
        *,
        turn_log: TurnLogEntry | None = None,
    ) -> SessionContext:
        del tenant_id
        context = self._sessions.get(session_id)
        if context is None:
            raise ValueError(f"Session not found: {session_id}")
        updated = context.model_copy(
            update={"state": state, "turn_index": context.turn_index + 1},
        )
        self._sessions[session_id] = updated
        if session_id in self._meta:
            self._meta[session_id]["updated_at"] = datetime.now(timezone.utc)
        if turn_log is not None:
            self._turn_logs.setdefault(session_id, []).append(turn_log)
        return updated
