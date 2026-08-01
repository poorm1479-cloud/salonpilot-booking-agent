# NOTE: keep in sync with shared/types/enums/channel.ts
from enum import StrEnum


class ChannelEnum(StrEnum):
    WEB_DEBUG = "WEB_DEBUG"
    TWILIO = "TWILIO"
    CHAT = "CHAT"
    SMS = "SMS"
    VOICE = "VOICE"
