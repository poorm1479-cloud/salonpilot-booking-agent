from __future__ import annotations

import json
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.services.onboarding_ai_analyzer import (
    _dedupe_catalog_items,
    _estimate_chunk_max_tokens,
    _repair_truncated_json,
    _shrink_text_for_groq,
    clear_ai_cache,
    extract_service_catalog,
    extract_service_catalog_chunked,
    onboarding_ai_enabled,
)
from app.schemas.onboarding import ServiceCatalogItem


@pytest.fixture(autouse=True)
def _clear_cache(monkeypatch: pytest.MonkeyPatch) -> None:
    clear_ai_cache()
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    yield
    clear_ai_cache()


def _completion(payload: dict, *, finish_reason: str = "stop") -> MagicMock:
    message = MagicMock()
    message.content = json.dumps(payload)
    choice = MagicMock()
    choice.message = message
    choice.finish_reason = finish_reason
    completion = MagicMock()
    completion.choices = [choice]
    return completion


def _completion_raw(content: str, *, finish_reason: str = "stop") -> MagicMock:
    message = MagicMock()
    message.content = content
    choice = MagicMock()
    choice.message = message
    choice.finish_reason = finish_reason
    completion = MagicMock()
    completion.choices = [choice]
    return completion


def test_onboarding_ai_enabled_false_without_keys() -> None:
    assert onboarding_ai_enabled() is False


def test_onboarding_ai_enabled_with_openai_only(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    assert onboarding_ai_enabled() is True


def test_shrink_text_for_groq_respects_budget() -> None:
    long_text = "x" * 100_000
    shrunk, used_minimal = _shrink_text_for_groq(
        long_text,
        model_tpm_limit=6000,
        system_overhead_tokens=600,
        reserved_output_tokens=2500,
    )
    # available = 6000 - 600 - 2500 = 2900; chars = int(2900 * 4 * 0.8) = 9280
    assert used_minimal is False
    assert len(shrunk) == 9280
    assert shrunk == long_text[:9280]


def test_shrink_text_for_groq_keeps_short_text() -> None:
    short = "short menu text"
    shrunk, used_minimal = _shrink_text_for_groq(short)
    assert used_minimal is False
    assert shrunk == short


def test_shrink_text_for_groq_minimal_when_budget_exhausted() -> None:
    body = "abcdefghij" * 50
    shrunk, used_minimal = _shrink_text_for_groq(
        body,
        model_tpm_limit=1000,
        system_overhead_tokens=600,
        reserved_output_tokens=2500,
    )
    assert used_minimal is True
    assert len(shrunk) == 200
    assert shrunk == body[:200]


@pytest.mark.asyncio
async def test_extract_prefers_openai_when_configured(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GROQ_API_KEY", "groq-key")
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    payload = {
        "items": [{"category": "Hair", "name": "Blowout", "price_min": 55}],
        "description": None,
        "extraction_confidence": "high",
        "pages_used": [],
        "warnings": [],
    }
    openai_client = MagicMock()
    openai_client.chat.completions.create = AsyncMock(
        return_value=_completion(payload)
    )

    with patch(
        "app.services.onboarding_ai_analyzer.AsyncOpenAI",
        return_value=openai_client,
    ) as openai_cls:
        with patch("app.services.onboarding_ai_analyzer.AsyncGroq") as groq_cls:
            catalog = await extract_service_catalog("Blowout menu text")

    assert catalog.provider_used == "openai"
    assert catalog.extraction_confidence == "high"
    openai_cls.assert_called_once()
    groq_cls.assert_not_called()


@pytest.mark.asyncio
async def test_extract_falls_back_to_shrunk_groq_when_openai_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GROQ_API_KEY", "groq-key")
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    payload = {
        "items": [{"category": "Hair", "name": "Cut", "price_min": 40}],
        "description": "Fallback profile",
        "extraction_confidence": "medium",
        "pages_used": [],
        "warnings": [],
    }

    openai_client = MagicMock()
    openai_client.chat.completions.create = AsyncMock(side_effect=RuntimeError("boom"))
    groq_client = MagicMock()
    groq_client.chat.completions.create = AsyncMock(return_value=_completion(payload))

    with patch(
        "app.services.onboarding_ai_analyzer.AsyncOpenAI",
        return_value=openai_client,
    ):
        with patch(
            "app.services.onboarding_ai_analyzer.AsyncGroq",
            return_value=groq_client,
        ):
            catalog = await extract_service_catalog("some salon text " * 5000)

    assert catalog.provider_used == "groq"
    assert catalog.extraction_confidence == "low"
    assert any("shrunk" in warning.lower() for warning in catalog.warnings)


@pytest.mark.asyncio
async def test_extract_uses_openai_when_groq_missing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    payload = {
        "items": [
            {
                "category": "Hair",
                "name": "Haircut",
                "price_min": 40,
                "price_max": 60,
                "price_unit": "range",
                "duration_min": 45,
                "source_page": "https://example.test/services",
            }
        ],
        "description": "A cozy neighborhood salon.",
        "extraction_confidence": "medium",
        "pages_used": ["https://example.test/services"],
        "warnings": [],
    }
    openai_client = MagicMock()
    openai_client.chat.completions.create = AsyncMock(
        return_value=_completion(payload)
    )

    with patch(
        "app.services.onboarding_ai_analyzer.AsyncOpenAI",
        return_value=openai_client,
    ) as openai_cls:
        with patch("app.services.onboarding_ai_analyzer.AsyncGroq") as groq_cls:
            catalog = await extract_service_catalog("Haircut forty dollars")

    assert catalog.provider_used == "openai"
    assert catalog.items[0].name == "Haircut"
    openai_cls.assert_called_once()
    groq_cls.assert_not_called()


@pytest.mark.asyncio
async def test_complete_json_warns_when_finish_reason_is_length(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    payload = {
        "items": [{"category": "Hair", "name": "Cut", "price_min": 30}],
        "description": None,
        "extraction_confidence": "medium",
        "pages_used": [],
        "warnings": [],
    }
    openai_client = MagicMock()
    openai_client.chat.completions.create = AsyncMock(
        return_value=_completion(payload, finish_reason="length")
    )

    with patch(
        "app.services.onboarding_ai_analyzer.AsyncOpenAI",
        return_value=openai_client,
    ):
        catalog = await extract_service_catalog("Cut $30 Color $80 Highlight $120")

    assert any("truncated" in warning.lower() for warning in catalog.warnings)
    assert any("finish_reason=length" in warning for warning in catalog.warnings)


@pytest.mark.asyncio
async def test_under_extraction_warning_when_few_items_vs_prices(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    payload = {
        "items": [{"category": "Hair", "name": "Cut", "price_min": 30}],
        "description": None,
        "extraction_confidence": "low",
        "pages_used": [],
        "warnings": [],
    }
    openai_client = MagicMock()
    openai_client.chat.completions.create = AsyncMock(return_value=_completion(payload))

    source = " ".join(f"Service {i} ${i * 10}" for i in range(1, 12))
    with patch(
        "app.services.onboarding_ai_analyzer.AsyncOpenAI",
        return_value=openai_client,
    ):
        catalog = await extract_service_catalog(source)

    assert any("under-extraction" in warning for warning in catalog.warnings)


@pytest.mark.asyncio
async def test_extract_returns_empty_catalog_without_providers() -> None:
    catalog = await extract_service_catalog("ignored")
    assert catalog.items == []
    assert catalog.extraction_confidence == "low"
    assert catalog.warnings


@pytest.mark.asyncio
async def test_provider_max_tokens_constants_are_used(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.services import onboarding_ai_analyzer as analyzer

    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    monkeypatch.setenv("GROQ_API_KEY", "groq-key")
    payload = {
        "items": [{"category": "Hair", "name": "Cut", "price_min": 40}],
        "description": None,
        "extraction_confidence": "medium",
        "pages_used": [],
        "warnings": [],
    }

    openai_client = MagicMock()
    openai_client.chat.completions.create = AsyncMock(
        side_effect=RuntimeError("force groq")
    )
    groq_client = MagicMock()
    groq_client.chat.completions.create = AsyncMock(return_value=_completion(payload))

    with patch(
        "app.services.onboarding_ai_analyzer.AsyncOpenAI",
        return_value=openai_client,
    ):
        with patch(
            "app.services.onboarding_ai_analyzer.AsyncGroq",
            return_value=groq_client,
        ):
            await extract_service_catalog("salon menu text")

    openai_kwargs = openai_client.chat.completions.create.await_args.kwargs
    groq_kwargs = groq_client.chat.completions.create.await_args.kwargs
    assert openai_kwargs["max_tokens"] == analyzer._OPENAI_CHUNK_MAX_TOKENS
    assert groq_kwargs["max_tokens"] == analyzer._GROQ_MAX_TOKENS


@pytest.mark.asyncio
async def test_invalid_model_error_is_logged_clearly(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    from openai import APIStatusError

    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    response = MagicMock()
    response.status_code = 400
    response.headers = {}
    error = APIStatusError(
        "Invalid model id specified",
        response=response,
        body={"error": {"message": "Invalid model"}},
    )
    error.status_code = 400  # type: ignore[attr-defined]

    openai_client = MagicMock()
    openai_client.chat.completions.create = AsyncMock(side_effect=error)

    with caplog.at_level("ERROR"):
        with patch(
            "app.services.onboarding_ai_analyzer.AsyncOpenAI",
            return_value=openai_client,
        ):
            catalog = await extract_service_catalog("anything")

    assert catalog.items == []
    assert any("invalid/inaccessible" in record.message for record in caplog.records)
    assert any(
        "model configuration error" in warning and "invalid model ID" in warning
        for warning in catalog.warnings
    )


@pytest.mark.asyncio
async def test_minimal_groq_budget_adds_warning(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("GROQ_API_KEY", "groq-key")
    payload = {
        "items": [{"category": "Hair", "name": "Cut", "price_min": 20}],
        "description": None,
        "extraction_confidence": "medium",
        "pages_used": [],
        "warnings": [],
    }
    groq_client = MagicMock()
    groq_client.chat.completions.create = AsyncMock(return_value=_completion(payload))

    with patch(
        "app.services.onboarding_ai_analyzer._shrink_text_for_groq",
        return_value=("tiny", True),
    ):
        with patch(
            "app.services.onboarding_ai_analyzer.AsyncGroq",
            return_value=groq_client,
        ):
            catalog = await extract_service_catalog("menu")

    assert any(
        "Groq TPM budget too small even for minimal request" in warning
        for warning in catalog.warnings
    )


def _chunk_keyed_side_effect(
    payloads: dict[str, dict],
    *,
    fail_once: set[str] = frozenset(),
    fail_always: set[str] = frozenset(),
    call_counts: dict[str, int] | None = None,
):
    """Build an AsyncMock side_effect keyed by which chunk name appears in the
    request payload, so behavior doesn't depend on concurrent call ordering."""
    counts = call_counts if call_counts is not None else {}

    async def _side_effect(*args, **kwargs):
        content = kwargs["messages"][-1]["content"]
        chunk_name = next(name for name in payloads if name in content)
        counts[chunk_name] = counts.get(chunk_name, 0) + 1
        if chunk_name in fail_always:
            raise RuntimeError("chunk boom")
        if chunk_name in fail_once and counts[chunk_name] == 1:
            raise RuntimeError("chunk boom")
        return _completion(payloads[chunk_name])

    return _side_effect


@pytest.mark.asyncio
async def test_chunked_transient_failure_recovers_on_retry(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A single timed-out/transient chunk failure should not drop its services —
    it gets retried once and its items still make it into the catalog."""
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    monkeypatch.setenv("GROQ_API_KEY", "groq-key")

    payloads = {
        "chunk-a": {
            "items": [{"category": "Hair", "name": "Cut", "price_min": 40}],
            "description": None,
            "extraction_confidence": "high",
            "pages_used": [],
            "warnings": [],
        },
        "chunk-b": {
            "items": [{"category": "Hair", "name": "Color", "price_min": 80}],
            "description": None,
            "extraction_confidence": "medium",
            "pages_used": [],
            "warnings": [],
        },
        "chunk-c": {
            "items": [{"category": "Color", "name": "Balayage", "price_min": 150}],
            "description": None,
            "extraction_confidence": "medium",
            "pages_used": [],
            "warnings": [],
        },
    }
    call_counts: dict[str, int] = {}
    openai_client = MagicMock()
    openai_client.chat.completions.create = AsyncMock(
        side_effect=_chunk_keyed_side_effect(
            payloads, fail_once={"chunk-b"}, call_counts=call_counts
        )
    )
    progress: list[tuple[int, int]] = []

    with patch(
        "app.services.onboarding_ai_analyzer.AsyncOpenAI",
        return_value=openai_client,
    ):
        with patch("app.services.onboarding_ai_analyzer.AsyncGroq") as groq_cls:
            catalog = await extract_service_catalog_chunked(
                ["chunk-a", "chunk-b", "chunk-c"],
                on_chunk_done=lambda done, total: progress.append((done, total)),
            )

    assert {item.name for item in catalog.items} == {"Cut", "Color", "Balayage"}
    assert not catalog.warnings
    assert call_counts["chunk-b"] == 2
    groq_cls.assert_not_called()
    assert progress[-1] == (3, 3)


@pytest.mark.asyncio
async def test_chunked_partial_failure_merges_without_groq(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    monkeypatch.setenv("GROQ_API_KEY", "groq-key")

    payloads = {
        "chunk-a": {
            "items": [{"category": "Hair", "name": "Cut", "price_min": 40}],
            "description": None,
            "extraction_confidence": "high",
            "pages_used": [],
            "warnings": [],
        },
        "chunk-c": {
            "items": [{"category": "Color", "name": "Balayage", "price_min": 150}],
            "description": None,
            "extraction_confidence": "medium",
            "pages_used": [],
            "warnings": [],
        },
    }
    openai_client = MagicMock()
    openai_client.chat.completions.create = AsyncMock(
        side_effect=_chunk_keyed_side_effect(payloads, fail_always={"chunk-b"})
    )
    progress: list[tuple[int, int]] = []

    with patch(
        "app.services.onboarding_ai_analyzer.AsyncOpenAI",
        return_value=openai_client,
    ):
        with patch("app.services.onboarding_ai_analyzer.AsyncGroq") as groq_cls:
            catalog = await extract_service_catalog_chunked(
                ["chunk-a", "chunk-b", "chunk-c"],
                on_chunk_done=lambda done, total: progress.append((done, total)),
            )

    assert {item.name for item in catalog.items} == {"Cut", "Balayage"}
    assert catalog.extraction_confidence == "medium"  # min of high/medium; failure keeps <= medium
    assert any(
        "Chunk 2/3 extraction failed after retry" in warning
        for warning in catalog.warnings
    )
    groq_cls.assert_not_called()
    assert progress[-1] == (3, 3)


@pytest.mark.asyncio
async def test_chunked_all_fail_triggers_groq_via_extract_service_catalog(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    monkeypatch.setenv("GROQ_API_KEY", "groq-key")
    groq_payload = {
        "items": [{"category": "Hair", "name": "Cut", "price_min": 30}],
        "description": None,
        "extraction_confidence": "medium",
        "pages_used": [],
        "warnings": [],
    }

    openai_client = MagicMock()
    openai_client.chat.completions.create = AsyncMock(side_effect=RuntimeError("nope"))
    groq_client = MagicMock()
    groq_client.chat.completions.create = AsyncMock(
        return_value=_completion(groq_payload)
    )

    with patch(
        "app.services.onboarding_ai_analyzer.AsyncOpenAI",
        return_value=openai_client,
    ):
        with patch(
            "app.services.onboarding_ai_analyzer.AsyncGroq",
            return_value=groq_client,
        ) as groq_cls:
            catalog = await extract_service_catalog(
                "fallback merged text",
                chunks=["c1", "c2", "c3"],
            )

    assert catalog.provider_used == "groq"
    assert catalog.items[0].name == "Cut"
    # Each of the 3 chunks is retried once before falling back to Groq.
    assert openai_client.chat.completions.create.await_count == 6
    groq_cls.assert_called_once()


def test_dedupe_prefers_more_complete_item() -> None:
    sparse = ServiceCatalogItem(category="Hair", name="Cut")
    rich = ServiceCatalogItem(
        category="Hair",
        name="Cut",
        price_min=40,
        price_max=60,
        price_unit="range",
        duration_min=45,
        source_page="https://example.test/services",
    )
    merged = _dedupe_catalog_items([sparse, rich])
    assert len(merged) == 1
    assert merged[0].price_min == 40
    assert merged[0].duration_min == 45


def test_estimate_chunk_max_tokens_min_and_cap() -> None:
    assert _estimate_chunk_max_tokens("no prices here") == 2000
    dense = " ".join(f"Service {i} ${i + 10}" for i in range(100))
    assert _estimate_chunk_max_tokens(dense) == 6000


def test_repair_truncated_json_keeps_complete_objects_only() -> None:
    truncated = (
        '{"items": [{"name": "A", "price_min": 10}, '
        '{"name": "B", "price_min": 20}, {"name": "C", "pri'
    )
    repaired = _repair_truncated_json(truncated)
    assert repaired is not None
    assert [item["name"] for item in repaired["items"]] == ["A", "B"]


def test_repair_truncated_json_returns_none_without_complete_object() -> None:
    assert _repair_truncated_json('{"items": [{"name": "A", "pri') is None


def test_repair_truncated_json_returns_none_without_items_key() -> None:
    assert _repair_truncated_json('{"services": [{"name": "A"}]}') is None


@pytest.mark.asyncio
async def test_complete_json_recovers_truncated_items(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    truncated = (
        '{"items": [{"category": "Hair", "name": "Cut", "price_min": 30}, '
        '{"category": "Hair", "name": "Color", "price_min": 80}, '
        '{"category": "Hair", "name": "Highlight", "pri'
    )
    openai_client = MagicMock()
    openai_client.chat.completions.create = AsyncMock(
        return_value=_completion_raw(truncated, finish_reason="length")
    )

    with patch(
        "app.services.onboarding_ai_analyzer.AsyncOpenAI",
        return_value=openai_client,
    ):
        catalog = await extract_service_catalog("Cut $30 Color $80 Highlight $120")

    assert catalog.extraction_confidence == "low"
    assert [item.name for item in catalog.items] == ["Cut", "Color"]
    assert any("recovered" in warning.lower() for warning in catalog.warnings)


@pytest.mark.asyncio
async def test_complete_json_raises_on_unrecoverable_truncation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    openai_client = MagicMock()
    openai_client.chat.completions.create = AsyncMock(
        return_value=_completion_raw(
            '{"items": [{"name": "A", "pri',
            finish_reason="length",
        )
    )

    with patch(
        "app.services.onboarding_ai_analyzer.AsyncOpenAI",
        return_value=openai_client,
    ):
        catalog = await extract_service_catalog("broken")

    # Single unrecoverable chunk → overall extraction failure (empty catalog).
    assert catalog.items == []
    assert catalog.extraction_confidence == "low"
    assert any(
        "truncated and could not be repaired" in warning
        or "extraction failed" in warning.lower()
        for warning in catalog.warnings
    )


@pytest.mark.asyncio
async def test_complete_json_raises_on_invalid_non_truncated_json(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    openai_client = MagicMock()
    openai_client.chat.completions.create = AsyncMock(
        return_value=_completion_raw("not-json-at-all", finish_reason="stop")
    )

    with patch(
        "app.services.onboarding_ai_analyzer.AsyncOpenAI",
        return_value=openai_client,
    ):
        catalog = await extract_service_catalog("menu")

    assert catalog.items == []
    assert any("failed" in warning.lower() for warning in catalog.warnings)


@pytest.mark.asyncio
async def test_malicious_llm_prices_coerced_without_raising(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Hostile/odd LLM output must coerce, not kill the enrichment path."""
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    payload = {
        "items": [
            {
                "category": "Hair",
                "name": "Evil Cut " + ("X" * 250),
                "price_min": -99,
                "price_max": 10,
                "price_unit": "fixed",
                "duration_min": 99999,
                "service_type": "core",
                "requires_consultation": False,
                "included_items": [f"step-{i}" for i in range(55)],
            },
            {
                "category": "Color",
                "name": "Inverted Range",
                "price_min": 80,
                "price_max": 40,
                "price_unit": "range",
                "duration_min": 60,
                "service_type": "core",
                "requires_consultation": False,
                "included_items": None,
            },
        ],
        "description": None,
        "extraction_confidence": "medium",
        "pages_used": [],
        "warnings": [],
    }
    client = MagicMock()
    client.chat.completions.create = AsyncMock(return_value=_completion(payload))
    with patch(
        "app.services.onboarding_ai_analyzer.AsyncOpenAI",
        return_value=client,
    ):
        catalog = await extract_service_catalog("attacker-controlled website text")

    assert len(catalog.items) == 2
    evil = catalog.items[0]
    assert evil.price_min is None
    assert evil.price_max == 10
    assert evil.duration_min is None
    assert len(evil.name) == 200
    assert evil.included_items is not None
    assert len(evil.included_items) == 50

    inverted = catalog.items[1]
    assert inverted.price_min is None
    assert inverted.price_max is None
    assert inverted.duration_min == 60
