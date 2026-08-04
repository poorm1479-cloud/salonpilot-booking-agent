"""Map orchestrator turn results to Twilio Voice TwiML."""

from __future__ import annotations

from twilio.twiml.voice_response import Gather, VoiceResponse

from app.schemas.enums.stage import StageEnum
from app.schemas.turn import TurnResult

VOICE_GATHER_PATH = "/twilio/voice/gather"
VOICE_PROCESS_PATH = "/twilio/voice/process"
VOICE_LANGUAGE = "en-US"

COMPLETED_CLOSING = "If you need anything else, please call again. Thank you."
TRANSFER_UNAVAILABLE = (
    "Sorry, we cannot connect you to a staff member right now. Please call back later."
)
TRANSFER_CONNECTING = "I'll connect you now."
PROCESSING_MESSAGE = "One moment please, I'm checking that for you."
NO_INPUT_PROMPT = "Sorry, could you please say that again?"
NO_INPUT_HANGUP = (
    "We didn't receive a response, so I'll end the call. "
    "Please call back if you still need help."
)


def processing_twiml() -> str:
    response = VoiceResponse()
    response.say(PROCESSING_MESSAGE, language=VOICE_LANGUAGE)
    response.redirect(VOICE_PROCESS_PATH, method="POST")
    return str(response)


def no_input_twiml(retry_count: int, *, max_retries: int = 2) -> str:
    response = VoiceResponse()
    if retry_count > max_retries:
        response.say(NO_INPUT_HANGUP, language=VOICE_LANGUAGE)
        response.hangup()
        return str(response)

    gather = Gather(input="speech", action=VOICE_GATHER_PATH, speech_timeout="auto")
    response.say(NO_INPUT_PROMPT, language=VOICE_LANGUAGE)
    response.append(gather)
    return str(response)


def error_twiml(message: str) -> str:
    response = VoiceResponse()
    response.say(message, language=VOICE_LANGUAGE)
    response.hangup()
    return str(response)


def greeting_twiml(greeting: str) -> str:
    response = VoiceResponse()
    gather = Gather(input="speech", action=VOICE_GATHER_PATH, speech_timeout="auto")
    response.say(greeting, language=VOICE_LANGUAGE)
    response.append(gather)
    return str(response)


def turn_result_to_twiml(
    turn_result: TurnResult,
    *,
    transfer_phone_number: str | None = None,
) -> str:
    response = VoiceResponse()
    stage = turn_result.state.stage
    text = turn_result.message.text

    if stage in (StageEnum.COMPLETED, StageEnum.CANCELLED):
        response.say(text, language=VOICE_LANGUAGE)
        response.say(COMPLETED_CLOSING, language=VOICE_LANGUAGE)
        response.hangup()
        return str(response)

    if stage == StageEnum.TRANSFERRED:
        if transfer_phone_number:
            response.say(TRANSFER_CONNECTING, language=VOICE_LANGUAGE)
            response.dial(transfer_phone_number)
        else:
            if text:
                response.say(text, language=VOICE_LANGUAGE)
            response.say(TRANSFER_UNAVAILABLE, language=VOICE_LANGUAGE)
            response.hangup()
        return str(response)

    gather = Gather(input="speech", action=VOICE_GATHER_PATH, speech_timeout="auto")
    response.say(text, language=VOICE_LANGUAGE)
    response.append(gather)
    return str(response)
