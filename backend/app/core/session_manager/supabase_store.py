from datetime import datetime, timezone
from typing import Any

from postgrest.exceptions import APIError
from supabase import Client

from app.db.supabase_client import get_supabase_client
from app.core.session_manager.context import SessionContext
from app.core.session_manager.store import SessionStore, TurnLogEntry
from app.schemas.state import StateSnapshot


def _maybe_single_data(response: object) -> dict[str, Any] | None:
    if response is None:
        return None
    data = getattr(response, "data", None)
    if not data:
        return None
    if isinstance(data, dict):
        return data
    if isinstance(data, list) and data:
        return data[0]
    return None


def _row_to_context(row: dict[str, Any]) -> SessionContext:
    state_raw = row.get("state") or {}
    return SessionContext(
        session_id=str(row["id"]),
        tenant_id=str(row["tenant_id"]) if row.get("tenant_id") else None,
        turn_index=int(row.get("turn_index", 0)),
        state=StateSnapshot.model_validate(state_raw),
    )


class SupabaseSessionStore(SessionStore):
    def __init__(self, client: Client | None = None) -> None:
        self._client_override = client

    @property
    def _client(self) -> Client:
        if self._client_override is not None:
            return self._client_override
        return get_supabase_client()

    def create(
        self,
        context: SessionContext,
        *,
        channel: str = "web_debug",
        external_id: str | None = None,
    ) -> SessionContext:
        if not context.tenant_id:
            raise ValueError("tenant_id is required for Supabase session storage")
        payload: dict[str, Any] = {
            "id": context.session_id,
            "tenant_id": context.tenant_id,
            "channel": channel,
            "stage": context.state.stage.value,
            "state": context.state.model_dump(mode="json"),
            "turn_index": context.turn_index,
        }
        if external_id is not None:
            payload["external_id"] = external_id
        inserted = self._client.table("conversations").insert(payload).execute()
        rows = inserted.data or []
        if not rows:
            raise RuntimeError("Failed to create conversation session")
        return _row_to_context(rows[0])

    def find_active_session(
        self,
        tenant_id: str,
        channel: str,
        external_id: str,
    ) -> SessionContext | None:
        response = (
            self._client.table("conversations")
            .select("id, tenant_id, turn_index, stage, state")
            .eq("tenant_id", tenant_id)
            .eq("channel", channel)
            .eq("external_id", external_id)
            .is_("ended_at", "null")
            .order("updated_at", desc=True)
            .limit(1)
            .execute()
        )
        rows = response.data or []
        if not rows:
            return None
        return _row_to_context(rows[0])

    def get(self, session_id: str) -> SessionContext | None:
        response = (
            self._client.table("conversations")
            .select("id, tenant_id, turn_index, stage, state")
            .eq("id", session_id)
            .maybe_single()
            .execute()
        )
        row = _maybe_single_data(response)
        if row is None:
            return None
        return _row_to_context(row)

    def update(self, context: SessionContext) -> SessionContext:
        if not context.tenant_id:
            raise ValueError("tenant_id is required for Supabase session storage")
        response = (
            self._client.table("conversations")
            .update(
                {
                    "state": context.state.model_dump(mode="json"),
                    "stage": context.state.stage.value,
                    "turn_index": context.turn_index,
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                }
            )
            .eq("id", context.session_id)
            .eq("tenant_id", context.tenant_id)
            .execute()
        )
        rows = response.data or []
        if not rows:
            raise ValueError(f"Session not found: {context.session_id}")
        return _row_to_context(rows[0])

    def increment_turn(self, tenant_id: str, session_id: str) -> SessionContext:
        response = self._client.rpc(
            "increment_conversation_turn",
            {
                "p_tenant_id": tenant_id,
                "p_conversation_id": session_id,
            },
        ).execute()
        rows = response.data or []
        if not rows:
            raise ValueError(f"Session not found: {session_id}")
        row = rows[0] if isinstance(rows, list) else rows
        return _row_to_context(row)

    def persist_turn(
        self,
        tenant_id: str | None,
        session_id: str,
        state: StateSnapshot,
        *,
        turn_log: TurnLogEntry | None = None,
    ) -> SessionContext:
        if not tenant_id:
            raise ValueError("tenant_id is required for Supabase session storage")
        payload: dict[str, Any] = {
            "p_conversation_id": session_id,
            "p_tenant_id": tenant_id,
            "p_state": state.model_dump(mode="json"),
            "p_stage": state.stage.value,
            "p_user_text": turn_log.user_text if turn_log is not None else "",
            "p_assistant_text": (
                turn_log.assistant_text if turn_log is not None else ""
            ),
            "p_intent": turn_log.intent if turn_log is not None else None,
            "p_entities": turn_log.entities if turn_log is not None else None,
            "p_decision_action": (
                turn_log.decision_action if turn_log is not None else None
            ),
        }
        try:
            response = self._client.rpc("persist_turn", payload).execute()
        except APIError as exc:
            message = str(exc).lower()
            if "conversation not found" in message or exc.code in (
                "P0001",
                "PGRST116",
            ):
                raise ValueError(f"Session not found: {session_id}") from exc
            raise
        new_turn_index = response.data
        if new_turn_index is None:
            raise ValueError(f"Session not found: {session_id}")
        return SessionContext(
            session_id=session_id,
            tenant_id=tenant_id,
            turn_index=int(new_turn_index),
            state=state,
        )
