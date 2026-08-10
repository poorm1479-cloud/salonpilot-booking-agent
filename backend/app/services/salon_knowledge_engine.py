from __future__ import annotations

import asyncio
import logging
import os
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

from app.db.places_client import (
    PlaceLookupError,
    fetch_place_details,
    google_places_enabled,
)
from app.db.serpapi_client import PlaceSearchResult
from app.db.website_crawler import fetch_salon_knowledge
from app.schemas.onboarding import (
    EnrichErrorEvent,
    EnrichFetchPageEvent,
    EnrichOnboardingRequest,
    EnrichProgressEvent,
    EnrichResultEvent,
    EnrichStageEvent,
    OnboardingEnrichmentResult,
    PlacesDetailsPayload,
    ServiceCatalog,
    catalog_to_salon_profile,
)
from app.services.onboarding_ai_analyzer import (
    extract_service_catalog,
    onboarding_ai_enabled,
)

logger = logging.getLogger(__name__)


@dataclass
class SkaeBundle:
    catalog: ServiceCatalog
    pages_used: list[str] = field(default_factory=list)
    sources_used: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


async def enrich_salon_onboarding_stream(
    request: EnrichOnboardingRequest,
) -> AsyncIterator[EnrichProgressEvent]:
    """Full onboarding enrichment: Places → SKAE (discovery/fetch/merge/AI) → result."""
    sources_used: list[str] = ["serpapi"]
    places_payload: PlacesDetailsPayload | None = None
    all_warnings: list[str] = []

    place_id = (request.place_id or request.serp_result.google_place_id or "").strip() or None

    if place_id and google_places_enabled():
        yield EnrichStageEvent(
            stage="places",
            status="started",
            message="Fetching details from Google Maps…",
        )
        try:
            places = await asyncio.to_thread(
                fetch_place_details,
                place_id,
                include_contact=True,
            )
            places_payload = PlacesDetailsPayload(
                place_id=places.place_id,
                name=places.name,
                formatted_address=places.formatted_address,
                lat=places.lat,
                lng=places.lng,
                website=places.website,
                phone=places.phone,
                weekday_text=places.weekday_text,
            )
            sources_used.append("google_places")
            yield EnrichStageEvent(
                stage="places",
                status="done",
                message="Google Maps details ready",
            )
        except PlaceLookupError as exc:
            logger.warning("Places enrichment lookup failed: %s", exc)
            yield EnrichStageEvent(
                stage="places",
                status="failed",
                message="Could not load Google Maps details; continuing with search data",
                detail=str(exc),
            )
    else:
        reason = (
            "Google Places is not configured"
            if not google_places_enabled()
            else "No place_id available"
        )
        yield EnrichStageEvent(
            stage="places",
            status="skipped",
            message=reason,
        )

    website_url = _resolve_website_url(places_payload, request.serp_result)
    places_context: dict[str, Any]
    if places_payload is not None:
        places_context = places_payload.model_dump(mode="json")
    else:
        places_context = _sanitize_serp_context(request.serp_result)

    bundle: SkaeBundle | None = None
    async for event in _run_skae(
        website_url=website_url,
        places_context=places_context,
    ):
        if isinstance(event, SkaeBundle):
            bundle = event
            continue
        yield event

    if bundle is None:
        bundle = SkaeBundle(
            catalog=ServiceCatalog(
                extraction_confidence="low",
                warnings=["SKAE did not return a result"],
            )
        )

    all_warnings.extend(bundle.warnings)
    for source in bundle.sources_used:
        if source not in sources_used:
            sources_used.append(source)

    salon_profile = None
    if (
        bundle.catalog.items
        or bundle.catalog.description
        or bundle.catalog.business_name
        or bundle.catalog.phone
        or bundle.catalog.address
        or bundle.catalog.business_hours
    ):
        salon_profile = catalog_to_salon_profile(bundle.catalog)

    result = OnboardingEnrichmentResult(
        places_details=places_payload,
        service_catalog=(
            bundle.catalog
            if (bundle.catalog.items or bundle.catalog.warnings)
            else None
        ),
        salon_profile=salon_profile,
        website_url=website_url,
        sources_used=sources_used,
        warnings=all_warnings,
    )
    yield EnrichStageEvent(
        stage="done",
        status="done",
        message="Almost done — please review the details",
    )
    yield EnrichResultEvent(data=result)


async def _run_skae(
    *,
    website_url: str | None,
    places_context: dict[str, Any] | None,
) -> AsyncIterator[EnrichProgressEvent | SkaeBundle]:
    if not website_url:
        yield EnrichStageEvent(
            stage="discovery",
            status="skipped",
            message="No website URL found",
        )
        yield EnrichStageEvent(stage="fetch", status="skipped", message="Skipped page fetch")
        yield EnrichStageEvent(stage="merge", status="skipped", message="Skipped merge")
        yield EnrichStageEvent(
            stage="ai_extract",
            status="skipped",
            message="Skipped AI extraction",
        )
        yield SkaeBundle(
            catalog=ServiceCatalog(
                extraction_confidence="low",
                warnings=["Website URL missing"],
            )
        )
        return

    yield EnrichStageEvent(
        stage="discovery",
        status="started",
        message="Checking site structure for service and menu pages…",
        detail=website_url,
    )

    progress_queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()

    def on_progress(event: dict[str, Any]) -> None:
        progress_queue.put_nowait(event)

    fetch_task = asyncio.create_task(
        asyncio.to_thread(fetch_salon_knowledge, website_url, on_progress=on_progress)
    )

    discovery_announced = False
    fetch_announced = False

    while True:
        if fetch_task.done() and progress_queue.empty():
            break
        try:
            raw = await asyncio.wait_for(progress_queue.get(), timeout=0.1)
        except TimeoutError:
            if fetch_task.done():
                while not progress_queue.empty():
                    raw = progress_queue.get_nowait()
                    for out in _map_progress(raw, discovery_announced, fetch_announced):
                        if out[0] == "flag":
                            if out[1] == "discovery":
                                discovery_announced = True
                            elif out[1] == "fetch":
                                fetch_announced = True
                        else:
                            yield out[1]
                break
            continue

        for out in _map_progress(raw, discovery_announced, fetch_announced):
            if out[0] == "flag":
                if out[1] == "discovery":
                    discovery_announced = True
                elif out[1] == "fetch":
                    fetch_announced = True
            else:
                yield out[1]

    fetch_result = None
    try:
        fetch_result = await fetch_task
    except Exception:
        logger.warning("SKAE fetch task crashed for %s", website_url, exc_info=True)

    if not discovery_announced:
        yield EnrichStageEvent(
            stage="discovery",
            status="failed" if fetch_result is None else "done",
            message=(
                "Could not inspect website structure"
                if fetch_result is None
                else "Discovery finished"
            ),
        )

    if fetch_result is None or not fetch_result.has_content:
        yield EnrichStageEvent(
            stage="fetch",
            status="failed",
            message="Could not read usable page text",
        )
        yield EnrichStageEvent(stage="merge", status="skipped", message="Skipped merge")
        yield EnrichStageEvent(
            stage="ai_extract",
            status="skipped",
            message="Skipped AI extraction",
        )
        yield EnrichErrorEvent(
            message="We could not read the website. You can fill in details manually.",
            recoverable=True,
        )
        warnings = list(fetch_result.warnings) if fetch_result else []
        yield SkaeBundle(
            catalog=ServiceCatalog(
                extraction_confidence="low",
                warnings=["No usable website text", *warnings],
            ),
            warnings=warnings,
        )
        return

    sources_used = ["website_crawl"]
    warnings = list(fetch_result.warnings)
    ok_pages = sum(1 for page in fetch_result.pages if page.ok)
    if not fetch_announced:
        yield EnrichStageEvent(
            stage="fetch",
            status="started",
            message="Fetching service pages…",
        )
    yield EnrichStageEvent(
        stage="fetch",
        status="done",
        message=f"Fetched {ok_pages} page(s)",
        current=ok_pages,
        total=len(fetch_result.pages),
    )

    yield EnrichStageEvent(
        stage="merge",
        status="started",
        message="Merging page text for AI extraction…",
    )
    merged_text = fetch_result.combined_text
    if fetch_result.contact and fetch_result.contact.has_any:
        contact_block = _format_crawl_contact(fetch_result.contact)
        merged_text = f"{contact_block}\n\n{merged_text}".strip()
    text_chunks = fetch_result.chunks(
        target_items_per_chunk=20,
        max_chunks=None,
    )
    # Inject contact once (first chunk only) so it does not dilute every AI request.
    if fetch_result.contact and fetch_result.contact.has_any and text_chunks:
        contact_block = _format_crawl_contact(fetch_result.contact)
        text_chunks = [
            (
                f"{contact_block}\n\n{chunk}".strip()
                if index == 0
                else chunk
            )
            for index, chunk in enumerate(text_chunks)
        ]
    pages_used = fetch_result.pages_used
    sources_used.append("merge")
    yield EnrichStageEvent(
        stage="merge",
        status="done",
        message=(
            f"Merged text from {len(pages_used)} page(s) "
            f"into {len(text_chunks) or 1} AI chunk(s)"
        ),
    )

    if not onboarding_ai_enabled():
        yield EnrichStageEvent(
            stage="ai_extract",
            status="skipped",
            message="AI extraction is not configured",
        )
        catalog = ServiceCatalog(
            extraction_confidence="low",
            pages_used=pages_used,
            warnings=["AI extraction is not configured", *warnings],
        )
        catalog = _apply_crawl_contact(catalog, fetch_result.contact)
        yield SkaeBundle(
            catalog=catalog,
            pages_used=pages_used,
            sources_used=sources_used,
            warnings=warnings + catalog.warnings,
        )
        return

    using_openai = bool((os.getenv("OPENAI_API_KEY") or "").strip())
    chunk_total = max(len(text_chunks), 1)
    yield EnrichStageEvent(
        stage="ai_extract",
        status="started",
        message=(
            f"OpenAI is organizing the service catalog (0/{chunk_total})…"
            if using_openai
            else "AI is organizing the service catalog…"
        ),
        current=0,
        total=chunk_total if using_openai else None,
    )

    chunk_progress: asyncio.Queue[tuple[int, int]] = asyncio.Queue()

    def on_chunk_done(completed: int, total: int) -> None:
        chunk_progress.put_nowait((completed, total))

    extract_task = asyncio.create_task(
        extract_service_catalog(
            merged_text,
            chunks=text_chunks or None,
            places_context=places_context,
            pages_used=pages_used,
            on_chunk_done=on_chunk_done if using_openai else None,
        )
    )

    while not extract_task.done():
        try:
            completed, total = await asyncio.wait_for(chunk_progress.get(), timeout=0.05)
        except TimeoutError:
            continue
        yield EnrichStageEvent(
            stage="ai_extract",
            status="started",
            message=f"AI is organizing the service list ({completed}/{total})",
            current=completed,
            total=total,
        )

    while not chunk_progress.empty():
        completed, total = chunk_progress.get_nowait()
        yield EnrichStageEvent(
            stage="ai_extract",
            status="started",
            message=f"AI is organizing the service list ({completed}/{total})",
            current=completed,
            total=total,
        )

    catalog = await extract_task
    warnings.extend([w for w in catalog.warnings if w not in warnings])
    catalog = _apply_crawl_contact(catalog, fetch_result.contact)

    if catalog.items:
        sources_used.append("ai_analysis")
        warning_hits = [
            warning
            for warning in catalog.warnings
            if any(
                token in warning.lower()
                for token in ("under-extraction", "truncated", "shrunk", "failed")
            )
        ]
        if warning_hits:
            yield EnrichStageEvent(
                stage="ai_extract",
                status="done_with_warnings",
                message=f"Extracted {len(catalog.items)} service(s) with warnings",
                detail="; ".join(warning_hits),
            )
        else:
            yield EnrichStageEvent(
                stage="ai_extract",
                status="done",
                message=f"Extracted {len(catalog.items)} service(s)",
                detail=catalog.provider_used,
            )
    else:
        yield EnrichStageEvent(
            stage="ai_extract",
            status="failed",
            message="AI did not find a usable service list",
            detail=catalog.provider_used,
        )
        yield EnrichErrorEvent(
            message="AI could not extract services. You can enter them manually.",
            recoverable=True,
        )

    yield SkaeBundle(
        catalog=catalog,
        pages_used=pages_used,
        sources_used=sources_used,
        warnings=warnings,
    )


def _map_progress(
    event: dict[str, Any],
    discovery_announced: bool,
    fetch_announced: bool,
) -> list[tuple[str, Any]]:
    outs: list[tuple[str, Any]] = []
    event_type = event.get("type")

    if event_type == "cache_hit":
        if not discovery_announced:
            outs.append(("flag", "discovery"))
            outs.append(
                (
                    "event",
                    EnrichStageEvent(
                        stage="discovery",
                        status="done",
                        message="Using cached site discovery",
                    ),
                )
            )
        if not fetch_announced:
            outs.append(("flag", "fetch"))
            outs.append(
                (
                    "event",
                    EnrichStageEvent(
                        stage="fetch",
                        status="started",
                        message="Using cached website data…",
                        detail=str(event.get("url") or ""),
                    ),
                )
            )
        return outs

    if event_type == "discovery_done":
        if not discovery_announced:
            outs.append(("flag", "discovery"))
            candidates = int(event.get("candidates") or 0)
            total_before_cap = int(event.get("total_before_cap") or candidates)
            message = f"Found {candidates} candidate page(s)"
            if total_before_cap > candidates:
                excluded = total_before_cap - candidates
                message = (
                    f"{message} ({excluded} page(s) excluded by processing cap)"
                )
            outs.append(
                (
                    "event",
                    EnrichStageEvent(
                        stage="discovery",
                        status="done",
                        message=message,
                    ),
                )
            )
        return outs

    if event_type != "fetch_page":
        return outs

    if not fetch_announced:
        outs.append(("flag", "fetch"))
        outs.append(
            (
                "event",
                EnrichStageEvent(
                    stage="fetch",
                    status="started",
                    message="Fetching service pages…",
                ),
            )
        )

    status = event.get("status")
    if status not in ("fetching", "ok", "failed"):
        return outs

    index = int(event.get("index") or 0)
    total = int(event.get("total") or 0)
    url = str(event.get("url") or "")
    if status == "fetching":
        message = f"Fetching page {index}/{total}"
    elif status == "ok":
        message = f"Fetched page {index}/{total}"
        if event.get("likely_js_rendered"):
            message = (
                f"{message} (page looks JS-rendered; little static text was available)"
            )
    else:
        message = f"Could not fetch page {index}/{total}"
        if event.get("likely_js_rendered"):
            message = (
                f"{message} (page looks JS-rendered; little static text was available)"
            )

    outs.append(
        (
            "event",
            EnrichFetchPageEvent(
                url=url,
                index=index,
                total=total,
                status=status,
                message=message,
            ),
        )
    )
    outs.append(
        (
            "event",
            EnrichStageEvent(
                stage="fetch",
                status="started",
                message=message,
                current=index,
                total=total,
                detail=url,
            ),
        )
    )
    return outs


def _resolve_website_url(
    places: PlacesDetailsPayload | None,
    serp: PlaceSearchResult,
) -> str | None:
    if places and places.website:
        return places.website.strip() or None
    if serp.website and serp.website.strip():
        return serp.website.strip()
    return None


_PLACEHOLDER_NAMES = frozenset({"salon", "unknown", "n/a", "na", "none", ""})
_PLACEHOLDER_ADDRESSES = frozenset({"unknown", "n/a", "na", "none", ""})


def _sanitize_serp_context(serp: PlaceSearchResult) -> dict[str, Any]:
    """Drop placeholder Serp stubs so website-only import does not bias AI."""
    context = serp.model_dump(mode="json")
    name = str(context.get("name") or "").strip()
    address = str(context.get("formatted_address") or "").strip()
    if name.lower() in _PLACEHOLDER_NAMES:
        context["name"] = None
    if address.lower() in _PLACEHOLDER_ADDRESSES:
        context["formatted_address"] = None
    # Website-only flows often send lat/lng = 0; omit to avoid fake geo hints.
    if context.get("lat") == 0 and context.get("lng") == 0:
        context["lat"] = None
        context["lng"] = None
    return context


def _format_crawl_contact(contact: Any) -> str:
    lines = ["### STRUCTURED_CONTACT"]
    if getattr(contact, "business_name", None):
        lines.append(f"business_name: {contact.business_name}")
    if getattr(contact, "phone", None):
        lines.append(f"phone: {contact.phone}")
    if getattr(contact, "address", None):
        lines.append(f"address: {contact.address}")
    return "\n".join(lines)


def _apply_crawl_contact(
    catalog: ServiceCatalog,
    contact: Any | None,
) -> ServiceCatalog:
    """Fill gaps in AI contact fields from deterministic crawl/JSON-LD facts.

    The crawl-extracted address comes from a structured JSON-LD/regex match
    against the full page, while the AI only sees it secondhand inside one
    chunk's text — so prefer the crawl address whenever it looks at least as
    complete (more comma-separated parts, e.g. "street, city, state zip" vs
    just "city"), not only when the AI field is empty.
    """
    if contact is None or not getattr(contact, "has_any", False):
        return catalog
    updates: dict[str, Any] = {}
    if not catalog.business_name and getattr(contact, "business_name", None):
        updates["business_name"] = contact.business_name
    if not catalog.phone and getattr(contact, "phone", None):
        updates["phone"] = contact.phone
    contact_address = getattr(contact, "address", None)
    if contact_address and contact_address.count(",") > (catalog.address or "").count(","):
        updates["address"] = contact_address
    if not updates:
        return catalog
    return catalog.model_copy(update=updates)
