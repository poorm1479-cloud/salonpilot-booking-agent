import inspect
import logging
import os
import time
from typing import Any, Literal

from app.core.nlu.providers.base import NLUProvider
from app.core.nlu.providers.exceptions import (
    NLUInvalidResponseError,
    NLUProviderAPIError,
    NLUProviderConfigError,
    NLUProviderError,
    NLUProviderTimeoutError,
)
from app.core.nlu.providers.groq import GroqProvider
from app.core.nlu.providers.mock import MockNLUProvider
from app.core.nlu.providers.openai import OpenAIProvider
from app.core.session_manager.context import SessionContext

logger = logging.getLogger(__name__)

_FALLBACK_EXCEPTIONS = (
    NLUProviderTimeoutError,
    NLUProviderAPIError,
    NLUInvalidResponseError,
)


class NLURouterProvider(NLUProvider):
    """Routes NLU to Groq first, then OpenAI; optional mock for local development."""

    def __init__(
        self,
        *,
        primary: NLUProvider | None = None,
        fallback: NLUProvider | None = None,
        mock_fallback: NLUProvider | None = None,
        allow_mock_fallback: bool | None = None,
    ) -> None:
        self._primary = primary or GroqProvider()
        self._fallback = fallback or OpenAIProvider()
        self._mock_fallback = mock_fallback or MockNLUProvider()
        if allow_mock_fallback is None:
            allow_mock_fallback = os.getenv("NLU_MOCK_FALLBACK", "true").lower() in (
                "1",
                "true",
                "yes",
            )
        self._allow_mock_fallback = allow_mock_fallback

    async def extract(self, text: str, context: SessionContext) -> dict[str, Any]:
        errors: list[str] = []

        for label, provider in (("groq", self._primary), ("openai", self._fallback)):
            try:
                return await self._extract_with_provider(label, provider, text, context)
            except NLUProviderConfigError as exc:
                errors.append(f"{label}: {exc}")
                logger.info("NLU provider not configured (%s): %s", label, exc)
            except _FALLBACK_EXCEPTIONS as exc:
                errors.append(f"{label}: {exc}")
                logger.warning("NLU provider failed (%s), trying fallback", label, exc_info=True)

        if self._allow_mock_fallback:
            logger.warning(
                "All LLM NLU providers unavailable; using mock NLU fallback. Details: %s",
                "; ".join(errors),
            )
            result = self._mock_fallback.extract(text, context)
            if inspect.isawaitable(result):
                result = await result
            return self._ensure_provider_meta(result, "mock")

        detail = "; ".join(errors) if errors else "No NLU providers configured."
        raise NLUProviderError(
            "NLU is unavailable. Configure GROQ_API_KEY and/or OPENAI_API_KEY, "
            f"or enable NLU_MOCK_FALLBACK for development. ({detail})"
        )

    @staticmethod
    async def _extract_with_provider(
        label: Literal["groq", "openai"],
        provider: NLUProvider,
        text: str,
        context: SessionContext,
    ) -> dict[str, Any]:
        started = time.perf_counter()
        result = provider.extract(text, context)
        if inspect.isawaitable(result):
            result = await result
        elapsed_ms = (time.perf_counter() - started) * 1000.0
        return NLURouterProvider._ensure_provider_meta(result, label, elapsed_ms)

    @staticmethod
    def _ensure_provider_meta(
        result: dict[str, Any],
        provider_used: Literal["groq", "openai", "mock"],
        wall_ms: float | None = None,
    ) -> dict[str, Any]:
        timing = result.get("provider_timing_ms")
        if timing is None and wall_ms is not None:
            timing = wall_ms
        enriched = dict(result)
        enriched["provider_used"] = provider_used
        if timing is not None:
            enriched["provider_timing_ms"] = timing
        return enriched
