from pydantic import BaseModel

from app.schemas.state import StateSnapshot


class SessionContext(BaseModel):
    session_id: str
    tenant_id: str | None
    turn_index: int
    state: StateSnapshot
