from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import re
import time
from collections.abc import Callable
from typing import Any, Literal

from groq import AsyncGroq
from groq import (
    APIConnectionError as GroqAPIConnectionError,
)
from groq import (
    APIStatusError as GroqAPIStatusError,
)
from groq import (
    APITimeoutError as GroqAPITimeoutError,
)
from groq import (
    RateLimitError as GroqRateLimitError,
)
from openai import (
    APIConnectionError as OpenAIAPIConnectionError,
)
from openai import (
    APIStatusError as OpenAIAPIStatusError,
)
from openai import (
    APITimeoutError as OpenAIAPITimeoutError,
)
from openai import AsyncOpenAI
from openai import (
    RateLimitError as OpenAIRateLimitError,
)
from pydantic import ValidationError

from app.core.nlu.providers.llm_utils import parse_json_content
from app.core.text_signals import count_price_signals
from app.schemas.onboarding import ServiceCatalog, ServiceCatalogItem

logger = logging.getLogger(__name__)

_CACHE_TTL_SECONDS = 600
# Keep the smaller/faster Groq model: Groq is only a rare TPM-safe fallback now.
_DEFAULT_GROQ_MODEL = "llama-3.1-8b-instant"
_DEFAULT_OPENAI_MODEL = "gpt-4.1-mini"
_TIMEOUT_SECONDS = 60.0
_OPENAI_MAX_TOKENS = 8000
# Floor for per-chunk output budget when price-signal density is low / unknown.
_OPENAI_CHUNK_MAX_TOKENS = 2000
_OPENAI_CHUNK_MAX_TOKENS_CAP = 6000
_OPENAI_CHUNK_CONCURRENCY = 4
_GROQ_MAX_TOKENS = 2500  # Groq is fallback-only; summarization-style replies are enough
_GROQ_TPM_LIMIT = 6000
_GROQ_SYSTEM_OVERHEAD_TOKENS = 600
_GROQ_MINIMAL_FALLBACK_CHARS = 200
_CONFIDENCE_RANK = {"high": 2, "medium": 1, "low": 0}
_RANK_TO_CONFIDENCE = {2: "high", 1: "medium", 0: "low"}

_SYSTEM_PROMPT = """You extract salon business details and a service catalog from merged website page texts.
Return a single JSON object only (no markdown) with this shape:
{
  "business_name": "Studio Lauren" or null,
  "phone": "+1 (555) 123-4567" or null,
  "address": "123 Main St, City, ST 12345" or null,
  "business_hours": {
    "Monday": "9:00 AM - 5:00 PM",
    "Tuesday": "9:00 AM - 5:00 PM",
    "Wednesday": "Closed"
  } or null,
  "items": [
    {
      "category": "Hair",
      "name": "Women's Haircut",
      "price_min": 45,
      "price_max": 65,
      "price_unit": "range",
      "duration_min": 45,
      "source_page": "https://example.com/services",
      "service_type": "core",
      "requires_consultation": false,
      "included_items": null
    },
    {
      "category": "Hair",
      "name": "Deep Conditioning Treatment",
      "price_min": 35,
      "price_max": 35,
      "price_unit": "fixed",
      "duration_min": 20,
      "source_page": "https://example.com/services",
      "service_type": "add_on",
      "requires_consultation": false,
      "included_items": null
    },
    {
      "category": "Packages",
      "name": "Color Refresh Package",
      "price_min": 300,
      "price_max": 300,
      "price_unit": "fixed",
      "duration_min": null,
      "source_page": "https://example.com/packages",
      "service_type": "package",
      "requires_consultation": false,
      "included_items": ["Roots touch up", "Color toning", "Haircut", "Blow dry"]
    },
    {
      "category": "Guest Experience",
      "name": "Complimentary coffee",
      "price_min": null,
      "price_max": null,
      "price_unit": null,
      "duration_min": null,
      "source_page": "https://example.com/",
      "service_type": "amenity",
      "requires_consultation": false,
      "included_items": null
    },
    {
      "category": "Color",
      "name": "Custom Color",
      "price_min": null,
      "price_max": null,
      "price_unit": "consultation_required",
      "duration_min": null,
      "source_page": "https://example.com/color",
      "service_type": "core",
      "requires_consultation": true,
      "included_items": null
    }
  ],
  "description": "2-3 sentence salon summary or null",
  "extraction_confidence": "high"|"medium"|"low",
  "pages_used": ["https://example.com/services"],
  "warnings": []
}

Business contact rules:
- Prefer facts from website_text (footer, contact, about, header, schema.org, tel: links).
- places_context may be incomplete or placeholder (e.g. name "Salon", address "Unknown"); do NOT copy placeholders.
- business_name: the salon/studio brand name shown on the site.
- phone: a public booking/contact phone if present; keep digits and common formatting.
- address: location string useful for a salon profile. Prefer full street + city + region + postal code. City/region alone is OK when that is all the site shows. Only use null when no location is present.
- business_hours: map weekday names (Monday..Sunday) to a human range like "9:00 AM - 5:00 PM", or "Closed". Use null when hours are not found.
- If STRUCTURED_CONTACT or FOOTER sections appear in the text, treat them as high-confidence sources for contact fields.
- If unsure about a contact field, use null rather than inventing.

service_type definitions:
- core: a primary bookable service on its own (cut, color, perm, etc.)
- add_on: a paid add-on attached to a core service (deep treatment, scalp massage, etc.). Prefer items that have a price.
- package: a priced bundle of multiple core/add-on services. Put component names in included_items. Do NOT also list those components as separate top-level core items when they only appear as package contents.
- amenity: hospitality extras with no price (coffee, blanket, wifi, complimentary shampoo). Hints: "complimentary", "free", "included", "on us".

Pricing rules:
- Prefer facts present in SOURCE_PAGE sections; do not invent services or prices.
- Extract EVERY distinct priced or bookable service you can find; do not summarize or omit items.
- When the same service appears multiple times, keep the more detailed entry (with price/duration).
- price_unit: "fixed" when min==max, "starting_at" when only a floor price is given, "range" for min-max.
- If wording says "book a consultation", "pricing after consultation", "price varies", or similar, do NOT invent numbers. Set price_unit="consultation_required", requires_consultation=true, and leave price_min/price_max null.
- If wording gives a floor like "Starting at $150" and also requires consultation for the final price, set price_min accordingly, requires_consultation=true, and use price_unit="starting_at" (not consultation_required).
- If unsure, use null / [] and lower extraction_confidence.
- Include source_page when attributable.
"""

_CHUNK_SYSTEM_PROMPT = (
    _SYSTEM_PROMPT
    + "\nThis text is only a chunk (partial) of the full website. "
    "Extract services present in this chunk, and any business contact/hours "
    "facts present in this chunk."
)

_ai_cache: dict[str, tuple[float, ServiceCatalog]] = {}


class OnboardingAIError(Exception):
    """Raised when an LLM call fails and fallback may be attempted."""


def onboarding_ai_enabled() -> bool:
    return bool(_groq_api_key() or _openai_api_key())


def clear_ai_cache() -> None:
    """Clear in-memory AI analysis cache (for tests)."""
    _ai_cache.clear()


def _estimate_chunk_max_tokens(
    chunk_text: str,
    *,
    min_tokens: int = _OPENAI_CHUNK_MAX_TOKENS,
    max_tokens: int = _OPENAI_CHUNK_MAX_TOKENS_CAP,
    tokens_per_item: int = 80,
    base_overhead: int = 500,
) -> int:
    """Estimate output tokens from price-signal density in a chunk.

    Assumes roughly ``tokens_per_item`` output tokens per catalog item and
    scales the budget with chunk density instead of a fixed cap.
    """
    signal_count = count_price_signals(chunk_text)
    estimated = base_overhead + signal_count * tokens_per_item
    estimated_tokens = max(min_tokens, min(max_tokens, estimated))
    logger.info(
        "chunk max_tokens estimated=%d, price_signals=%d",
        estimated_tokens,
        signal_count,
    )
    return estimated_tokens


def _repair_truncated_json(content: str) -> dict[str, Any] | None:
    """Recover complete ``items`` objects from JSON cut off by max_tokens.

    Drops the incomplete trailing object and re-closes the array/object.
    Returns None when recovery is impossible.
    """
    items_key_match = re.search(r'"items"\s*:\s*\[', content)
    if not items_key_match:
        return None

    array_start = items_key_match.end()
    depth = 0
    obj_start: int | None = None
    last_complete_end: int | None = None
    in_string = False
    escape = False

    i = array_start
    n = len(content)
    while i < n:
        ch = content[i]
        if in_string:
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_string = False
        else:
            if ch == '"':
                in_string = True
            elif ch == "{":
                if depth == 0:
                    obj_start = i
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0 and obj_start is not None:
                    last_complete_end = i + 1
                    obj_start = None
        i += 1

    if last_complete_end is None:
        return None

    items_json = content[array_start:last_complete_end]
    repaired = '{"items": [' + items_json + "]}"
    try:
        parsed = json.loads(repaired)
    except json.JSONDecodeError:
        return None
    if not isinstance(parsed, dict):
        return None
    return parsed


def _shrink_text_for_groq(
    text: str,
    *,
    model_tpm_limit: int = _GROQ_TPM_LIMIT,
    system_overhead_tokens: int = _GROQ_SYSTEM_OVERHEAD_TOKENS,
    reserved_output_tokens: int = _GROQ_MAX_TOKENS,
) -> tuple[str, bool]:
    """Shrink merged text so a single Groq call stays under a TPM budget.

    Token count is approximated as len(text) // 4 — English-centric estimate;
    non-Latin-heavy text may be under-counted. We do NOT chunk/retry within the
    same minute — TPM is a per-minute total, so splitting still burns the same
    budget. Shrink once (with output-token reservation + 20% safety margin)
    and send a single fallback request.

    Returns (shrunk_text, used_minimal_fallback).
    """
    body = text or ""
    available_input_tokens = (
        model_tpm_limit - system_overhead_tokens - reserved_output_tokens
    )
    if available_input_tokens <= 0:
        return body[:_GROQ_MINIMAL_FALLBACK_CHARS], True

    # Apply a 20% safety margin on the char budget derived from the token estimate.
    budget_chars = int(available_input_tokens * 4 * 0.8)
    if len(body) <= budget_chars:
        return body, False
    return body[:budget_chars], False


async def extract_service_catalog(
    merged_text: str = "",
    *,
    chunks: list[str] | None = None,
    places_context: dict[str, Any] | None = None,
    pages_used: list[str] | None = None,
    on_chunk_done: Callable[[int, int], None] | None = None,
) -> ServiceCatalog:
    """Extract ServiceCatalog via parallel OpenAI chunks, then shrunk Groq fallback.

    Pass ``chunks`` for multi-page parallel extraction. If only ``merged_text`` is
    provided (legacy callers), it is treated as a single chunk.
    Groq fallback runs only when every OpenAI chunk fails (or OpenAI is unset).
    """
    text_chunks = [c.strip() for c in (chunks or []) if c and c.strip()]
    fallback_text = (merged_text or "").strip()
    if not text_chunks:
        if fallback_text:
            text_chunks = [fallback_text]
        else:
            return ServiceCatalog(
                extraction_confidence="low",
                pages_used=pages_used or [],
                warnings=["No website text available for AI extraction"],
            )
    if not fallback_text:
        fallback_text = "\n\n".join(text_chunks)

    if not onboarding_ai_enabled():
        return ServiceCatalog(
            extraction_confidence="low",
            pages_used=pages_used or [],
            warnings=["AI extraction is not configured (set GROQ_API_KEY or OPENAI_API_KEY)"],
        )

    cache_key = _cache_key(fallback_text, places_context, chunks=text_chunks)
    now = time.monotonic()
    cached = _ai_cache.get(cache_key)
    if cached is not None:
        cached_at, catalog = cached
        if now - cached_at < _CACHE_TTL_SECONDS:
            return catalog.model_copy(deep=True)

    openai_key = _openai_api_key()
    groq_key = _groq_api_key()
    catalog: ServiceCatalog | None = None
    errors: list[str] = []
    all_openai_chunks_failed = False

    if openai_key:
        catalog, successes, failures = await _run_openai_chunked(
            text_chunks,
            places_context=places_context,
            pages_used=pages_used,
            api_key=openai_key,
            on_chunk_done=on_chunk_done,
        )
        if successes == 0:
            all_openai_chunks_failed = True
            for warning in catalog.warnings:
                if warning.startswith("Chunk ") and "extraction failed" in warning:
                    errors.append(warning)
            catalog = None
            logger.warning(
                "All OpenAI SKAE chunks failed (%s); trying shrunk Groq fallback",
                failures,
            )
    elif groq_key:
        all_openai_chunks_failed = True

    if catalog is None and groq_key and all_openai_chunks_failed:
        catalog = await _try_shrunk_groq(
            fallback_text,
            places_context=places_context,
            pages_used=pages_used,
            api_key=groq_key,
            errors=errors,
            force_low_confidence=True,
            warning=(
                "OpenAI extraction failed; retried with a shrunk request to Groq "
                "(text truncated to fit TPM budget) — some services may be missing"
                if openai_key
                else (
                    "OpenAI unavailable; used a shrunk request to Groq "
                    "(text truncated to fit TPM budget) — some services may be missing"
                )
            ),
        )

    if catalog is None:
        return ServiceCatalog(
            extraction_confidence="low",
            pages_used=pages_used or [],
            warnings=["AI extraction failed; manual entry required", *errors],
        )

    if pages_used and not catalog.pages_used:
        catalog.pages_used = list(pages_used)

    _apply_classification_warnings(catalog)
    _apply_under_extraction_heuristic(catalog, fallback_text)

    # Do not cache empty/failed extractions — they poison retries for 10 minutes.
    if catalog.items:
        _ai_cache[cache_key] = (now, catalog)
    return catalog.model_copy(deep=True)


async def extract_service_catalog_chunked(
    chunks: list[str],
    *,
    places_context: dict[str, Any] | None = None,
    pages_used: list[str] | None = None,
    on_chunk_done: Callable[[int, int], None] | None = None,
) -> ServiceCatalog:
    """Parallel OpenAI extraction over text chunks (no Groq fallback).

    Partial chunk failures still return merged successes. When every chunk fails,
    returns an empty low-confidence catalog with per-chunk failure warnings.
    """
    text_chunks = [c.strip() for c in chunks if c and c.strip()]
    if not text_chunks:
        return ServiceCatalog(
            extraction_confidence="low",
            pages_used=pages_used or [],
            warnings=["No website text available for AI extraction"],
        )

    openai_key = _openai_api_key()
    if not openai_key:
        return ServiceCatalog(
            extraction_confidence="low",
            pages_used=pages_used or [],
            warnings=["OpenAI is not configured for chunked extraction"],
        )

    catalog, _successes, _failures = await _run_openai_chunked(
        text_chunks,
        places_context=places_context,
        pages_used=pages_used,
        api_key=openai_key,
        on_chunk_done=on_chunk_done,
    )
    if pages_used and not catalog.pages_used:
        catalog.pages_used = list(pages_used)
    _apply_classification_warnings(catalog)
    _apply_under_extraction_heuristic(catalog, "\n\n".join(text_chunks))
    return catalog


async def _run_openai_chunked(
    chunks: list[str],
    *,
    places_context: dict[str, Any] | None,
    pages_used: list[str] | None,
    api_key: str,
    on_chunk_done: Callable[[int, int], None] | None,
) -> tuple[ServiceCatalog, int, int]:
    model = os.getenv("ONBOARDING_OPENAI_MODEL", _DEFAULT_OPENAI_MODEL)
    total = len(chunks)
    semaphore = asyncio.Semaphore(_OPENAI_CHUNK_CONCURRENCY)

    async def _attempt(chunk: str) -> ServiceCatalog:
        async with semaphore:
            messages = _build_messages(
                chunk,
                places_context,
                pages_used,
                system_prompt=_CHUNK_SYSTEM_PROMPT,
            )
            return await _complete_json(
                provider="openai",
                api_key=api_key,
                model=model,
                messages=messages,
                max_tokens=_estimate_chunk_max_tokens(chunk),
            )

    async def _one(index: int, chunk: str) -> tuple[int, ServiceCatalog | Exception]:
        try:
            return index, await _attempt(chunk)
        except Exception as first_exc:
            # A single slow/timed-out chunk shouldn't permanently drop its
            # services from the catalog — retry once before giving up. By
            # now other chunks have likely freed the semaphore, so the retry
            # isn't competing with the full initial burst.
            logger.info(
                "Chunk %s/%s failed, retrying once: %s",
                index + 1,
                total,
                first_exc,
            )
            try:
                return index, await _attempt(chunk)
            except Exception as retry_exc:
                return index, retry_exc

    tasks = [
        asyncio.create_task(_one(index, chunk)) for index, chunk in enumerate(chunks)
    ]
    outcomes: dict[int, ServiceCatalog | Exception] = {}
    completed = 0
    for fut in asyncio.as_completed(tasks):
        index, outcome = await fut
        outcomes[index] = outcome
        completed += 1
        if on_chunk_done is not None:
            on_chunk_done(completed, total)

    merged_items: list[ServiceCatalogItem] = []
    warnings: list[str] = []
    descriptions: list[str] = []
    confidences: list[str] = []
    pages: list[str] = []
    business_names: list[str] = []
    phones: list[str] = []
    addresses: list[str] = []
    business_hours: dict[str, str] = {}
    successes = 0
    failures = 0

    for index in range(total):
        outcome = outcomes[index]
        if isinstance(outcome, Exception):
            failures += 1
            reason = str(outcome) or type(outcome).__name__
            warnings.append(
                f"Chunk {index + 1}/{total} extraction failed after retry: {reason}"
            )
            continue
        successes += 1
        merged_items.extend(outcome.items)
        for warning in outcome.warnings:
            if warning not in warnings:
                warnings.append(warning)
        if outcome.description:
            descriptions.append(outcome.description)
        if outcome.business_name:
            business_names.append(outcome.business_name)
        if outcome.phone:
            phones.append(outcome.phone)
        if outcome.address:
            addresses.append(outcome.address)
        if outcome.business_hours:
            for day, hours in outcome.business_hours.items():
                key = str(day).strip()
                value = str(hours).strip()
                if key and value and key not in business_hours:
                    business_hours[key] = value
        confidences.append(outcome.extraction_confidence)
        for page in outcome.pages_used:
            if page not in pages:
                pages.append(page)

    if successes == 0:
        return (
            ServiceCatalog(
                items=[],
                description=None,
                extraction_confidence="low",
                pages_used=pages_used or pages,
                warnings=warnings,
                provider_used="openai",
            ),
            successes,
            failures,
        )

    confidence = _merge_chunk_confidence(confidences, had_failures=failures > 0)
    description = max(descriptions, key=len) if descriptions else None
    return (
        ServiceCatalog(
            items=_dedupe_catalog_items(merged_items),
            business_name=_pick_best_text(business_names),
            phone=_pick_best_text(phones, prefer_shortest=True),
            address=_pick_best_text(addresses),
            business_hours=business_hours or None,
            description=description,
            extraction_confidence=confidence,
            pages_used=pages_used or pages,
            warnings=warnings,
            provider_used="openai",
        ),
        successes,
        failures,
    )


def _pick_best_text(
    values: list[str],
    *,
    prefer_shortest: bool = False,
) -> str | None:
    cleaned = [value.strip() for value in values if value and value.strip()]
    if not cleaned:
        return None
    placeholderish = {"salon", "unknown", "n/a", "na", "none"}
    usable = [value for value in cleaned if value.lower() not in placeholderish]
    pool = usable or cleaned
    if prefer_shortest:
        return min(pool, key=len)
    return max(pool, key=len)


def _merge_chunk_confidence(
    confidences: list[str],
    *,
    had_failures: bool,
) -> Literal["high", "medium", "low"]:
    if not confidences:
        return "low"
    lowest = min(_CONFIDENCE_RANK.get(c, 0) for c in confidences)
    label = _RANK_TO_CONFIDENCE[lowest]
    if had_failures and label == "high":
        return "medium"
    return label  # type: ignore[return-value]


def _item_fill_score(item: ServiceCatalogItem) -> int:
    score = 0
    for value in (
        item.price_min,
        item.price_max,
        item.price_unit,
        item.duration_min,
        item.source_page,
        item.included_items,
    ):
        if value is None:
            continue
        if value == []:
            continue
        score += 1
    if item.requires_consultation:
        score += 1
    return score


def _dedupe_catalog_items(items: list[ServiceCatalogItem]) -> list[ServiceCatalogItem]:
    best: dict[tuple[str, str], ServiceCatalogItem] = {}
    order: list[tuple[str, str]] = []
    for item in items:
        key = (item.category.lower().strip(), item.name.lower().strip())
        existing = best.get(key)
        if existing is None:
            best[key] = item
            order.append(key)
            continue
        if _item_fill_score(item) > _item_fill_score(existing):
            best[key] = item
    return [best[key] for key in order]


async def _try_shrunk_groq(
    text: str,
    *,
    places_context: dict[str, Any] | None,
    pages_used: list[str] | None,
    api_key: str,
    errors: list[str],
    force_low_confidence: bool = True,
    warning: str | None = None,
) -> ServiceCatalog | None:
    shrunk, used_minimal_fallback = _shrink_text_for_groq(text)
    messages = _build_messages(shrunk, places_context, pages_used)
    try:
        catalog = await _complete_json(
            provider="groq",
            api_key=api_key,
            model=os.getenv("ONBOARDING_GROQ_MODEL", _DEFAULT_GROQ_MODEL),
            messages=messages,
        )
    except OnboardingAIError as exc:
        errors.append(f"groq: {exc}")
        logger.warning("Shrunk Groq SKAE extraction failed", exc_info=True)
        return None

    if force_low_confidence:
        catalog.extraction_confidence = "low"
    note = warning or (
        "OpenAI extraction failed; retried with a shrunk request to Groq "
        "(text truncated to fit TPM budget) — some services may be missing"
    )
    if note not in catalog.warnings:
        catalog.warnings.append(note)
    if used_minimal_fallback:
        minimal_warning = "Groq TPM budget too small even for minimal request"
        if minimal_warning not in catalog.warnings:
            catalog.warnings.append(minimal_warning)
    return catalog


def _build_messages(
    text: str,
    places_context: dict[str, Any] | None,
    pages_used: list[str] | None,
    *,
    system_prompt: str = _SYSTEM_PROMPT,
) -> list[dict[str, str]]:
    user_payload = {
        "website_text": text,
        "places_context": places_context or {},
        "known_pages": pages_used or [],
    }
    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": json.dumps(user_payload, ensure_ascii=False)},
    ]


def _apply_classification_warnings(catalog: ServiceCatalog) -> None:
    for item in catalog.items:
        if (
            item.service_type == "add_on"
            and item.price_min is None
            and item.price_max is None
            and not item.requires_consultation
        ):
            warning = (
                f"add_on item '{item.name}' has no price and no consultation flag; "
                "may be misclassified"
            )
            if warning not in catalog.warnings:
                catalog.warnings.append(warning)
        if item.service_type == "package" and not item.included_items:
            warning = f"package item '{item.name}' has no included_items listed"
            if warning not in catalog.warnings:
                catalog.warnings.append(warning)


def _apply_under_extraction_heuristic(catalog: ServiceCatalog, merged_text: str) -> None:
    price_signal_count = count_price_signals(merged_text)
    if price_signal_count <= 0:
        return
    # Amenities are intentionally unpriced; do not count them against price recall.
    priced_or_bookable = [
        item for item in catalog.items if item.service_type != "amenity"
    ]
    if len(priced_or_bookable) < (price_signal_count / 2):
        warning = (
            f"Extracted {len(priced_or_bookable)} items but detected ~{price_signal_count} "
            "price-like patterns in source text; possible under-extraction"
        )
        if warning not in catalog.warnings:
            catalog.warnings.append(warning)


# Backwards-compatible wrapper for older callers/tests.
async def analyze_salon_content(
    crawled_text: str,
    *,
    places_context: dict[str, Any] | None = None,
):
    from app.schemas.onboarding import catalog_to_salon_profile

    catalog = await extract_service_catalog(
        crawled_text,
        places_context=places_context,
    )
    if not catalog.items and catalog.extraction_confidence == "low":
        return None
    return catalog_to_salon_profile(catalog)


def _groq_api_key() -> str | None:
    key = (os.getenv("GROQ_API_KEY") or "").strip()
    return key or None


def _openai_api_key() -> str | None:
    key = (os.getenv("OPENAI_API_KEY") or "").strip()
    return key or None


def _cache_key(
    text: str,
    places_context: dict[str, Any] | None,
    *,
    chunks: list[str] | None = None,
) -> str:
    payload = json.dumps(
        {
            "text": text,
            "chunks": chunks or [],
            "places": places_context or {},
        },
        sort_keys=True,
        ensure_ascii=False,
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


async def _complete_json(
    *,
    provider: Literal["groq", "openai"],
    api_key: str,
    model: str,
    messages: list[dict[str, str]],
    max_tokens: int | None = None,
) -> ServiceCatalog:
    try:
        if provider == "groq":
            content, finish_reason = await _call_groq(
                api_key=api_key, model=model, messages=messages
            )
        else:
            content, finish_reason = await _call_openai(
                api_key=api_key,
                model=model,
                messages=messages,
                max_tokens=max_tokens if max_tokens is not None else _OPENAI_MAX_TOKENS,
            )

        payload: dict[str, Any] | None = None
        recovered_from_truncation = False
        try:
            payload = parse_json_content(content)
        except Exception:
            if finish_reason == "length":
                repaired = _repair_truncated_json(content or "")
                if repaired is not None:
                    payload = repaired
                    recovered_from_truncation = True
                else:
                    raise OnboardingAIError(
                        f"{provider} response truncated and could not be repaired"
                    ) from None
            else:
                raise

        catalog = ServiceCatalog.model_validate(payload)
        catalog.provider_used = provider
        if recovered_from_truncation:
            catalog.extraction_confidence = "low"
            recovered_count = len(payload.get("items", []) if payload else [])
            warning = (
                f"Response truncated by max_tokens; recovered {recovered_count} "
                "complete items before cutoff"
            )
            if warning not in catalog.warnings:
                catalog.warnings.append(warning)
            logger.warning(
                "Repaired truncated AI JSON, provider=%s, model=%s, items=%s",
                provider,
                model,
                recovered_count,
            )
        elif finish_reason == "length":
            logger.warning(
                "AI response may have been truncated by max_tokens, provider=%s, model=%s",
                provider,
                model,
            )
            warning = "AI response may have been truncated (finish_reason=length)"
            if warning not in catalog.warnings:
                catalog.warnings.append(warning)
        return catalog
    except (ValidationError, OnboardingAIError) as exc:
        if isinstance(exc, OnboardingAIError):
            raise
        raise OnboardingAIError(f"{provider} returned invalid ServiceCatalog JSON") from exc
    except Exception as exc:
        raise OnboardingAIError(f"{provider} SKAE extraction failed: {exc}") from exc


async def _call_groq(
    *,
    api_key: str,
    model: str,
    messages: list[dict[str, str]],
) -> tuple[str, str]:
    client = AsyncGroq(api_key=api_key, timeout=_TIMEOUT_SECONDS)
    try:
        completion = await asyncio.wait_for(
            client.chat.completions.create(
                model=model,
                messages=messages,
                temperature=0.1,
                max_tokens=_GROQ_MAX_TOKENS,
                response_format={"type": "json_object"},
            ),
            timeout=_TIMEOUT_SECONDS,
        )
    except asyncio.TimeoutError as exc:
        raise OnboardingAIError("Groq request timed out") from exc
    except GroqRateLimitError as exc:
        raise OnboardingAIError(f"Groq API error: {exc}") from exc
    except GroqAPIStatusError as exc:
        _raise_provider_api_error("groq", model, exc)
    except GroqAPIConnectionError as exc:
        raise OnboardingAIError(f"Groq API error: {exc}") from exc
    except GroqAPITimeoutError as exc:
        raise OnboardingAIError(f"Groq API error: {exc}") from exc
    choice = completion.choices[0]
    finish_reason = getattr(choice, "finish_reason", None) or "stop"
    return choice.message.content or "", str(finish_reason)


async def _call_openai(
    *,
    api_key: str,
    model: str,
    messages: list[dict[str, str]],
    max_tokens: int = _OPENAI_MAX_TOKENS,
) -> tuple[str, str]:
    client = AsyncOpenAI(api_key=api_key, timeout=_TIMEOUT_SECONDS)
    try:
        completion = await asyncio.wait_for(
            client.chat.completions.create(
                model=model,
                messages=messages,
                temperature=0.1,
                max_tokens=max_tokens,
                response_format={"type": "json_object"},
            ),
            timeout=_TIMEOUT_SECONDS,
        )
    except asyncio.TimeoutError as exc:
        raise OnboardingAIError("OpenAI request timed out") from exc
    except OpenAIRateLimitError as exc:
        raise OnboardingAIError(f"OpenAI API error: {exc}") from exc
    except OpenAIAPIStatusError as exc:
        _raise_provider_api_error("openai", model, exc)
    except OpenAIAPIConnectionError as exc:
        raise OnboardingAIError(f"OpenAI API error: {exc}") from exc
    except OpenAIAPITimeoutError as exc:
        raise OnboardingAIError(f"OpenAI API error: {exc}") from exc
    choice = completion.choices[0]
    finish_reason = getattr(choice, "finish_reason", None) or "stop"
    return choice.message.content or "", str(finish_reason)


def _raise_provider_api_error(
    provider: Literal["groq", "openai"],
    model: str,
    exc: Exception,
) -> None:
    status = getattr(exc, "status_code", None)
    message = str(exc).lower()
    if status == 400 and "invalid" in message and "model" in message:
        logger.error(
            "SKAE %s model ID appears invalid/inaccessible (model=%s) — "
            "check ONBOARDING_%s_MODEL env var",
            provider,
            model,
            provider.upper(),
        )
        raise OnboardingAIError(
            f"{provider} model configuration error (invalid model ID: {model})"
        ) from exc
    raise OnboardingAIError(f"{provider} API error: {exc}") from exc
