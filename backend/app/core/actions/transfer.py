from typing import Any

from app.core.session_manager.context import SessionContext


class TransferAction:
    """Placeholder for handoff to a human agent."""

    def transfer_to_human(self, context: SessionContext) -> dict[str, Any]:
        return {
            "transferred": True,
            "session_id": context.session_id,
            "queue": "default",
        }
