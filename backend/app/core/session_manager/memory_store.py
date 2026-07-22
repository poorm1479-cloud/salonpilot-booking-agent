from app.core.session_manager.context import SessionContext
from app.core.session_manager.store import SessionStore
from app.schemas.state import StateSnapshot


class MemorySessionStore(SessionStore):
    def __init__(self) -> None:
        self._sessions: dict[str, SessionContext] = {}

    def create(self, context: SessionContext) -> SessionContext:
        self._sessions[context.session_id] = context
        return context

    def get(self, session_id: str) -> SessionContext | None:
        return self._sessions.get(session_id)

    def update(self, context: SessionContext) -> SessionContext:
        self._sessions[context.session_id] = context
        return context

    def persist_turn(
        self,
        tenant_id: str | None,
        session_id: str,
        state: StateSnapshot,
    ) -> SessionContext:
        del tenant_id
        context = self._sessions.get(session_id)
        if context is None:
            raise ValueError(f"Session not found: {session_id}")
        updated = context.model_copy(
            update={"state": state, "turn_index": context.turn_index + 1},
        )
        self._sessions[session_id] = updated
        return updated
