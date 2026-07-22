from abc import ABC, abstractmethod
from typing import Any

from app.core.session_manager.context import SessionContext


class NLUProvider(ABC):
    """Abstract LLM-backed NLU source; returns structured raw dict, not domain schemas."""

    @abstractmethod
    async def extract(self, text: str, context: SessionContext) -> dict[str, Any]:
        """Return raw NLU payload, e.g. ``intent``, ``entities``, optional ``confidence``."""
