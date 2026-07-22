import json
import re
from typing import Any

from pydantic import ValidationError

from app.core.nlu.prompts.booking_nlu import BOOKING_NLU_SYSTEM_PROMPT
from app.core.session_manager.context import SessionContext
from app.schemas.nlu_raw import RawLLMResponse

from app.core.nlu.providers.exceptions import NLUInvalidResponseError

_JSON_FENCE_RE = re.compile(r"^```(?:json)?\s*(.*?)\s*```$", re.DOTALL | re.IGNORECASE)


def build_chat_messages(text: str, context: SessionContext) -> list[dict[str, str]]:
    user_payload = {
        "user_message": text,
        "conversation_history": context.state.conversation_history,
        "session": {
            "turn_index": context.turn_index,
            "stage": context.state.stage.value,
            "booking": context.state.booking.model_dump(),
            "customer": context.state.customer.model_dump(),
        },
    }
    return [
        {"role": "system", "content": BOOKING_NLU_SYSTEM_PROMPT},
        {"role": "user", "content": json.dumps(user_payload, ensure_ascii=False)},
    ]


def parse_json_content(content: str) -> dict[str, Any]:
    stripped = content.strip()
    if not stripped:
        raise NLUInvalidResponseError("LLM returned empty content")

    fence_match = _JSON_FENCE_RE.match(stripped)
    if fence_match:
        stripped = fence_match.group(1).strip()

    try:
        parsed = json.loads(stripped)
    except json.JSONDecodeError as exc:
        raise NLUInvalidResponseError("LLM response is not valid JSON") from exc

    if not isinstance(parsed, dict):
        raise NLUInvalidResponseError("LLM JSON root must be an object")
    return parsed


def validate_llm_payload(payload: dict[str, Any]) -> dict[str, Any]:
    try:
        validated = RawLLMResponse.model_validate(payload)
    except ValidationError as exc:
        raise NLUInvalidResponseError("LLM JSON failed schema validation") from exc
    return validated.to_provider_dict()
