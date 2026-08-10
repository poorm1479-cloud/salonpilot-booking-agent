"""Map orchestrator turn results to Twilio Voice TwiML."""

from __future__ import annotations

import re
from xml.sax.saxutils import escape

from twilio.twiml.voice_response import Gather, VoiceResponse

from app.schemas.enums.stage import StageEnum
from app.schemas.turn import TurnResult

VOICE_GATHER_PATH = "/twilio/voice/gather"
VOICE_PROCESS_PATH = "/twilio/voice/process"
VOICE_LANGUAGE = "en-US"
VOICE_NAME = "Polly.Joanna-Neural"
GATHER_TIMEOUT_SECONDS = 8

# Short pause between sentences for more natural pacing (tune after listening).
SENTENCE_BREAK_TIME = "250ms"
_SENTENCE_BOUNDARY = re.compile(r"(?<=[.!?])\s+")

COMPLETED_CLOSING = "If you need anything else, just give us a call. Thanks!"
TRANSFER_UNAVAILABLE = (
    "Sorry, we can't connect you to a staff member right now. "
    "Please call back a little later."
)
TRANSFER_CONNECTING = "Sure — I'll connect you now."
PROCESSING_MESSAGE = "One moment — I'm checking that for you."
NO_INPUT_PROMPT = "Sorry, I didn't catch that — could you say that again?"
NO_INPUT_PRESENCE_PROMPT = "I haven't heard anything — are you still there?"
NO_INPUT_HANGUP = (
    "I haven't heard back from you, so I'll go ahead and end the call here. "
    "Feel free to call again anytime."
)


def _to_ssml(text: str) -> str:
    """Build SSML body with short breaks between sentences.

    Twilio docs: do not wrap content in ``<speak>`` inside ``<Say>`` — ``<Say>``
    is already the SSML root. Escape XML special characters in the spoken text
    before inserting ``<break>`` tags.

    Important: do not pass this string to ``VoiceResponse.say(message=...)``.
    The twilio-python SDK XML-escapes the message body, which would speak the
    tags literally. Use ``_say()``, which nests ``Break`` via the SDK helpers.
    """
    stripped = text.strip()
    if not stripped:
        return ""
    sentences = [part for part in _SENTENCE_BOUNDARY.split(stripped) if part]
    if len(sentences) <= 1:
        return escape(stripped)
    break_tag = f'<break time="{SENTENCE_BREAK_TIME}"/>'
    return break_tag.join(escape(part) for part in sentences)


def _say(parent: VoiceResponse | Gather, text: str) -> None:
    """Append a ``<Say>`` with SSML sentence breaks (SDK-safe nesting).

    twilio-python 9.x escapes raw SSML in ``.say(message)``, so breaks must be
    added with ``Say.break_()`` and plain text via ``append``.
    """
    say = parent.say(voice=VOICE_NAME, language=VOICE_LANGUAGE)
    stripped = text.strip()
    if not stripped:
        return
    sentences = [part for part in _SENTENCE_BOUNDARY.split(stripped) if part]
    for index, sentence in enumerate(sentences):
        if index > 0:
            say.break_(time=SENTENCE_BREAK_TIME)
        say.append(sentence)


def _speech_gather() -> Gather:
    return Gather(
        input="speech",
        action=VOICE_GATHER_PATH,
        action_on_empty_result=True,
        speech_timeout="auto",
        timeout=GATHER_TIMEOUT_SECONDS,
    )


def _append_prompt_gather(response: VoiceResponse, prompt: str) -> None:
    """Nest Say inside Gather so Twilio keeps the prompt while listening."""
    gather = _speech_gather()
    _say(gather, prompt)
    response.append(gather)


def processing_twiml() -> str:
    response = VoiceResponse()
    _say(response, PROCESSING_MESSAGE)
    response.redirect(VOICE_PROCESS_PATH, method="POST")
    return str(response)


def no_input_twiml(retry_count: int, *, max_retries: int = 2) -> str:
    response = VoiceResponse()
    if retry_count > max_retries:
        _say(response, NO_INPUT_HANGUP)
        response.hangup()
        return str(response)

    prompt = NO_INPUT_PROMPT if retry_count <= 1 else NO_INPUT_PRESENCE_PROMPT
    _append_prompt_gather(response, prompt)
    return str(response)


def error_twiml(message: str) -> str:
    response = VoiceResponse()
    _say(response, message)
    response.hangup()
    return str(response)


def greeting_twiml(greeting: str) -> str:
    response = VoiceResponse()
    _append_prompt_gather(response, greeting)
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
        _say(response, text)
        _say(response, COMPLETED_CLOSING)
        response.hangup()
        return str(response)

    if stage == StageEnum.TRANSFERRED:
        if transfer_phone_number:
            _say(response, TRANSFER_CONNECTING)
            response.dial(transfer_phone_number)
        else:
            if text:
                _say(response, text)
            _say(response, TRANSFER_UNAVAILABLE)
            response.hangup()
        return str(response)

    _append_prompt_gather(response, text)
    return str(response)
