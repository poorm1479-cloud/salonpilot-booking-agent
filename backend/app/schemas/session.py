from pydantic import BaseModel

from app.schemas.enums.stage import StageEnum


class CreateSessionRequest(BaseModel):
    tenant_id: str


class CreateSessionResponse(BaseModel):
    session_id: str
    stage: StageEnum
