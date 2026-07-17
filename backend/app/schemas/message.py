# NOTE: keep in sync with shared/types/message.ts
from typing import Literal

from pydantic import BaseModel

from app.schemas.enums.channel import ChannelEnum


class UserInput(BaseModel):
    raw_text: str
    channel: ChannelEnum


class AssistantMessage(BaseModel):
    role: Literal["assistant"]
    text: str
