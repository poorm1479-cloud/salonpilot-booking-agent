from uuid import uuid4

from app.core.session_manager.context import SessionContext
from app.core.session_manager.store import SessionStore
from app.schemas.enums.stage import StageEnum
from app.schemas.state import BookingState, CustomerState, StateSnapshot


class SessionManager:
    def __init__(self, store: SessionStore) -> None:
        self._store = store

    def create_session(self, tenant_id: str | None = None) -> SessionContext:
        session_id = str(uuid4())
        initial_state = StateSnapshot(
            stage=StageEnum.START,
            booking=BookingState(
                service=None,
                date=None,
                time=None,
                staff=None,
            ),
            customer=CustomerState(
                id=None,
                name=None,
                phone=None,
            ),
            offered_slots=[],
            selected_slot_id=None,
            conversation_history=[],
        )
        context = SessionContext(
            session_id=session_id,
            tenant_id=tenant_id,
            turn_index=0,
            state=initial_state,
        )
        return self._store.create(context)

    def get_session(self, session_id: str) -> SessionContext | None:
        return self._store.get(session_id)

    def update_state(self, session_id: str, state: StateSnapshot) -> SessionContext:
        context = self._require_session(session_id)
        updated = context.model_copy(update={"state": state})
        return self._store.update(updated)

    def persist_turn(self, session_id: str, state: StateSnapshot) -> SessionContext:
        context = self._require_session(session_id)
        return self._store.persist_turn(context.tenant_id, session_id, state)

    def increment_turn(self, session_id: str) -> SessionContext:
        from app.core.session_manager.supabase_store import SupabaseSessionStore

        if isinstance(self._store, SupabaseSessionStore):
            context = self._require_session(session_id)
            if not context.tenant_id:
                raise ValueError(
                    f"tenant_id is required to increment turn for session: {session_id}"
                )
            return self._store.increment_turn(context.tenant_id, session_id)
        context = self._require_session(session_id)
        updated = context.model_copy(update={"turn_index": context.turn_index + 1})
        return self._store.update(updated)

    def _require_session(self, session_id: str) -> SessionContext:
        context = self._store.get(session_id)
        if context is None:
            raise ValueError(f"Session not found: {session_id}")
        return context
