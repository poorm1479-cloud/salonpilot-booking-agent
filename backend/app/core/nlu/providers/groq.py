import asyncio
import logging
import os
import time
from typing import Any

from groq import AsyncGroq, RateLimitError
from groq import APIConnectionError, APIStatusError, APITimeoutError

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


class GroqProvider(NLUProvider):
    """Primary NLU provider backed by Groq chat completions."""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        model: str = "llama-3.1-8b-instant",
        timeout_seconds: float = 30.0,
    ) -> None:
        self._api_key = api_key if api_key is not None else os.getenv("GROQ_API_KEY")
        self._model = model
        self._timeout_seconds = timeout_seconds
        self._client: AsyncGroq | None = None

    def _get_client(self) -> AsyncGroq:
        if not self._api_key:
            raise NLUProviderConfigError(
                "GROQ_API_KEY is not set. Add it to your environment or .env file."
            )
        if self._client is None:
            self._client = AsyncGroq(api_key=self._api_key, timeout=self._timeout_seconds)
        return self._client

    async def extract(self, text: str, context: SessionContext) -> dict[str, Any]:
        client = self._get_client()
        messages = build_chat_messages(text, context)

        groq_started = time.perf_counter()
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
            raise NLUProviderTimeoutError("Groq request timed out") from exc
        except APITimeoutError as exc:
            raise NLUProviderTimeoutError("Groq request timed out") from exc
        except RateLimitError as exc:
            raise NLUProviderAPIError("Groq rate limit exceeded") from exc
        except APIStatusError as exc:
            if exc.status_code in (402, 429):
                raise NLUProviderAPIError(f"Groq quota or rate limit error: {exc}") from exc
            raise NLUProviderAPIError(f"Groq API error: {exc}") from exc
        except APIConnectionError as exc:
            raise NLUProviderAPIError(f"Groq connection error: {exc}") from exc
        except Exception as exc:
            raise NLUProviderAPIError(f"Unexpected Groq error: {exc}") from exc

        provider_timing_ms = (time.perf_counter() - groq_started) * 1000.0
        content = completion.choices[0].message.content or ""
        try:
            payload = parse_json_content(content)
            result = validate_llm_payload(payload)
            result["provider_used"] = "groq"
            result["provider_timing_ms"] = provider_timing_ms
            return result
        except NLUInvalidResponseError:
            logger.warning("Groq returned invalid NLU JSON", exc_info=True)
            raise


GroqNLUProvider = GroqProvider
