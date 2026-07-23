from typing import Any

from app.core.session_manager.context import SessionContext


class CustomerAction:
    """Placeholder for customer lookup and registration."""

    def find_customer(self, context: SessionContext) -> dict[str, Any] | None:
        del context
        return None

    def create_customer(self, context: SessionContext) -> dict[str, Any]:
        del context
        return {"id": "mock-customer-id", "status": "created"}
