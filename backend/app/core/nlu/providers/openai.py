import asyncio
import logging
import os
import time
from typing import Any

from openai import (
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    AsyncOpenAI,
    RateLimitError,
)

from app.core.nlu.providers.base import NLUProvider
from app.core.nlu.providers.exceptions import (
    NLUInvalidResponseError,
    NLUProviderAPIError,
    NLUProviderConfigError,
    NLUProviderTimeoutError,
)
from app.core.nlu.providers.llm_utils import (
    build_chat_messages,
    parse_json_content,
    validate_llm_payload,
)
from app.core.session_manager.context import SessionContext

logger = logging.getLogger(__name__)


class OpenAIProvider(NLUProvider):
    """Fallback NLU provider backed by OpenAI chat completions."""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        model: str = "gpt-4.1-mini",
        timeout_seconds: float = 30.0,
    ) -> None:
        self._api_key = api_key if api_key is not None else os.getenv("OPENAI_API_KEY")
        self._model = model
        self._timeout_seconds = timeout_seconds

    async def extract(self, text: str, context: SessionContext) -> dict[str, Any]:
        if not self._api_key:
            raise NLUProviderConfigError(
                "OPENAI_API_KEY is not set. Add it to your environment or .env file."
            )

        client = AsyncOpenAI(api_key=self._api_key, timeout=self._timeout_seconds)
        messages = build_chat_messages(text, context)

        openai_started = time.perf_counter()
        try:
            completion = await asyncio.wait_for(
                client.chat.completions.create(
                    model=self._model,
                    messages=messages,
                    temperature=0.1,
                    response_format={"type": "json_object"},
                ),
                timeout=self._timeout_seconds,
            )
        except asyncio.TimeoutError as exc:
            raise NLUProviderTimeoutError("OpenAI request timed out") from exc
        except APITimeoutError as exc:
            raise NLUProviderTimeoutError("OpenAI request timed out") from exc
        except RateLimitError as exc:
            raise NLUProviderAPIError("OpenAI rate limit exceeded") from exc
        except APIStatusError as exc:
            if exc.status_code in (402, 429):
                raise NLUProviderAPIError(
                    f"OpenAI quota or rate limit error: {exc}"
                ) from exc
            raise NLUProviderAPIError(f"OpenAI API error: {exc}") from exc
        except APIConnectionError as exc:
            raise NLUProviderAPIError(f"OpenAI connection error: {exc}") from exc
        except Exception as exc:
            raise NLUProviderAPIError(f"Unexpected OpenAI error: {exc}") from exc

        provider_timing_ms = (time.perf_counter() - openai_started) * 1000.0
        content = completion.choices[0].message.content or ""
        try:
            payload = parse_json_content(content)
            result = validate_llm_payload(payload)
            result["provider_used"] = "openai"
            result["provider_timing_ms"] = provider_timing_ms
            return result
        except NLUInvalidResponseError:
            logger.warning("OpenAI returned invalid NLU JSON", exc_info=True)
            raise


OpenAINLUProvider = OpenAIProvider
