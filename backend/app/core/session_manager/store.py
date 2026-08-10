from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any

from app.core.session_manager.context import SessionContext
from app.schemas.state import StateSnapshot


@dataclass(frozen=True)
class TurnLogEntry:
    user_text: str
    assistant_text: str
    intent: str | None = None
    entities: dict[str, Any] | None = None
    decision_action: str | None = None


class SessionStore(ABC):
    @abstractmethod
    def create(
        self,
        context: SessionContext,
        *,
        channel: str = "web_debug",
        external_id: str | None = None,
    ) -> SessionContext:
        ...

    @abstractmethod
    def find_active_session(
        self,
        tenant_id: str,
        channel: str,
        external_id: str,
    ) -> SessionContext | None:
        ...

    @abstractmethod
    def get(self, session_id: str) -> SessionContext | None:
        ...

    @abstractmethod
    def update(self, context: SessionContext) -> SessionContext:
        ...

    @abstractmethod
    def persist_turn(
        self,
        tenant_id: str | None,
        session_id: str,
        state: StateSnapshot,
        *,
        turn_log: TurnLogEntry | None = None,
    ) -> SessionContext:
        ...
