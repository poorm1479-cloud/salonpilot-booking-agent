import json
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.core.nlu.providers.exceptions import NLUInvalidResponseError
from app.core.nlu.providers.groq import GroqProvider
from app.core.nlu.providers.llm_utils import parse_json_content
from app.core.nlu.providers.mock import MockNLUProvider
from app.core.nlu.providers.openai import OpenAIProvider
from app.core.nlu.providers.router import NLURouterProvider
from app.core.session_manager.context import SessionContext


def test_parse_json_content_strips_markdown_fence():
    raw = '```json\n{"intent": "ASK_PRICE"}\n```'
    assert parse_json_content(raw)["intent"] == "ASK_PRICE"


def test_parse_json_content_invalid_raises():
    with pytest.raises(NLUInvalidResponseError):
        parse_json_content("not json")


@pytest.mark.asyncio
async def test_groq_provider_parses_valid_json(session_context: SessionContext):
    payload = {
        "intent": "BOOK_APPOINTMENT",
        "confidence": 0.91,
        "entities": {
            "service": "haircut",
            "date": "tomorrow",
            "time": "3pm",
            "staff": None,
        },
    }
    message = MagicMock()
    message.content = json.dumps(payload)
    choice = MagicMock()
    choice.message = message
    completion = MagicMock()
    completion.choices = [choice]

    provider = GroqProvider(api_key="test-key")
    with patch.object(
        provider,
        "_api_key",
        "test-key",
    ), patch("app.core.nlu.providers.groq.AsyncGroq") as mock_client_cls:
        mock_client = mock_client_cls.return_value
        mock_client.chat.completions.create = AsyncMock(return_value=completion)

        result = await provider.extract("Book a haircut tomorrow at 3pm", session_context)

    assert result["intent"] == "BOOK_APPOINTMENT"
    assert result["entities"]["service"] == "haircut"
    assert result["confidence"] == pytest.approx(0.91)


@pytest.mark.asyncio
async def test_groq_provider_invalid_json_raises(session_context: SessionContext):
    message = MagicMock()
    message.content = "{bad json"
    choice = MagicMock()
    choice.message = message
    completion = MagicMock()
    completion.choices = [choice]

    provider = GroqProvider(api_key="test-key")
    with patch("app.core.nlu.providers.groq.AsyncGroq") as mock_client_cls:
        mock_client = mock_client_cls.return_value
        mock_client.chat.completions.create = AsyncMock(return_value=completion)

        with pytest.raises(NLUInvalidResponseError):
            await provider.extract("hello", session_context)


@pytest.mark.asyncio
async def test_openai_provider_used_as_fallback(session_context: SessionContext):
    groq = AsyncMock(side_effect=NLUInvalidResponseError("bad json"))
    openai_payload = {
        "intent": "CANCEL_APPOINTMENT",
        "confidence": 0.88,
        "entities": {},
    }

    openai_provider = OpenAIProvider(api_key="openai-key")
    message = MagicMock()
    message.content = json.dumps(openai_payload)
    choice = MagicMock()
    choice.message = message
    completion = MagicMock()
    completion.choices = [choice]

    with patch("app.core.nlu.providers.openai.AsyncOpenAI") as mock_client_cls:
        mock_client = mock_client_cls.return_value
        mock_client.chat.completions.create = AsyncMock(return_value=completion)

        router = NLURouterProvider(
            primary=MagicMock(extract=groq),
            fallback=openai_provider,
            allow_mock_fallback=False,
        )
        result = await router.extract("cancel my appointment", session_context)

    assert result["intent"] == "CANCEL_APPOINTMENT"
    groq.assert_awaited_once()


@pytest.mark.asyncio
async def test_mock_booking_without_book_keyword(session_context: SessionContext):
    provider = MockNLUProvider()
    result = await provider.extract(
        "I'd like a haircut tomorrow at 3pm",
        session_context,
    )
    assert "intent" in result
    assert result["intent"] == "BOOK_APPOINTMENT"
    assert result["entities"]["service"] == "haircut"
    assert result["entities"]["date"] == "tomorrow"
    assert result["entities"]["time"] == "3 pm"


@pytest.mark.asyncio
async def test_mock_always_includes_intent_key(session_context: SessionContext):
    provider = MockNLUProvider()
    result = await provider.extract("hello there", session_context)
    assert "intent" in result
    assert result["intent"] == "UNKNOWN"
    assert result["confidence"] == pytest.approx(0.3)


@pytest.mark.asyncio
async def test_router_mock_fallback_when_llms_unconfigured(session_context: SessionContext):
    router = NLURouterProvider(
        primary=GroqProvider(api_key=""),
        fallback=OpenAIProvider(api_key=""),
        mock_fallback=MockNLUProvider(),
        allow_mock_fallback=True,
    )
    result = await router.extract("I'd like to book a haircut", session_context)
    assert result["intent"] == "BOOK_APPOINTMENT"
    assert result["entities"]["service"] == "haircut"
