from __future__ import annotations

import ipaddress
import logging
import re
import socket
import time
import xml.etree.ElementTree as ET
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Literal
from urllib.parse import urljoin, urlparse, urlunparse

import httpx
from bs4 import BeautifulSoup

from app.core.text_signals import count_price_signals, split_text_by_price_signals

logger = logging.getLogger(__name__)

_CACHE_TTL_SECONDS = 600
_MAX_CANDIDATE_PAGES = 16
# Merge-stage cap only. Provider-specific shrinking (e.g. Groq TPM) happens later.
_MAX_TEXT_CHARS = 12000
_PAGE_TIMEOUT_SECONDS = 5.0
_HEAD_TIMEOUT_SECONDS = 3.0
_MAX_REDIRECTS = 5
_DEFAULT_TARGET_ITEMS_PER_CHUNK = 20
_DEFAULT_MAX_CHUNKS_FLOOR = 10
_DEFAULT_MAX_CHUNKS_CAP = 20
_USER_AGENT = "BookingAgentOnboardingBot/1.0 (+https://localhost; skae)"
_SUBSTANTIVE_PAGE_TYPES = frozenset({"pricing", "services", "menu", "treatments", "contact"})
_SOFT_PAGE_TYPES = frozenset({"home", "about"})

# Extra blocks not always covered by ipaddress flags on every Python version.
_BLOCKED_NETWORKS = (
    ipaddress.ip_network("169.254.0.0/16"),  # link-local / cloud metadata
    ipaddress.ip_network("fd00::/8"),  # unique local IPv6
)


class UnsafeHostError(Exception):
    """Raised when a crawl target resolves to a non-public / blocked address."""
_PATH_KEYWORDS = (
    "service",
    "services",
    "menu",
    "price",
    "pricing",
    "price-list",
    "pricelist",
    "treatment",
    "treatments",
    "book",
    "hair",
    "nail",
    "nails",
    "spa",
    "facial",
    "waxing",
    "rates",
    "about",
    "contact",
    "location",
    "find-us",
    "findus",
)

_NAV_TEXT_KEYWORDS = (
    "service",
    "services",
    "menu",
    "price",
    "pricing",
    "treatment",
    "treatments",
    "book",
    "hair",
    "nail",
    "nails",
    "spa",
    "facial",
    "waxing",
    "rates",
    "about",
    "contact",
    "location",
    "find us",
)

_HEURISTIC_PATHS = (
    "/services",
    "/service",
    "/menu",
    "/pricing",
    "/price-list",
    "/pricelist",
    "/prices",
    "/treatments",
    "/rates",
    "/contact",
    "/about",
    "/location",
    "/find-us",
)

_PAGE_TYPE_PRIORITY = {
    "pricing": 100,
    "services": 90,
    "menu": 85,
    "treatments": 80,
    "contact": 70,
    "about": 20,
    "home": 10,
    "other": 5,
}

_cache: dict[str, tuple[float, "KnowledgeFetchResult"]] = {}


@dataclass(frozen=True)
class CandidateUrl:
    url: str
    page_type: str
    source: Literal["root", "sitemap", "nav", "heuristic"]
    priority: int


@dataclass(frozen=True)
class DiscoveryResult:
    root_url: str
    candidate_pages: list[CandidateUrl] = field(default_factory=list)
    pdf_menus: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    requires_js_rendering: bool = False
    deferred_signals: list[str] = field(default_factory=list)
    total_candidates_before_cap: int = 0


@dataclass(frozen=True)
class PageContact:
    business_name: str | None = None
    phone: str | None = None
    address: str | None = None

    @property
    def has_any(self) -> bool:
        return bool(self.business_name or self.phone or self.address)


@dataclass(frozen=True)
class FetchedPage:
    url: str
    page_type: str
    text: str
    ok: bool
    priority: int = 0
    likely_js_rendered: bool = False


@dataclass(frozen=True)
class KnowledgeFetchResult:
    root_url: str
    pages: list[FetchedPage] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    contact: PageContact | None = None

    @property
    def combined_text(self) -> str:
        """Merge page texts with a fair per-page budget so no page is dropped entirely."""
        ranked = sorted(
            (page for page in self.pages if page.ok and page.text.strip()),
            key=lambda page: (-page.priority, page.url.lower()),
        )
        if not ranked:
            return ""

        page_count = len(ranked)
        # Reserve a little room for "\n\n" separators between blocks.
        usable = max(page_count * 64, _MAX_TEXT_CHARS - max(0, page_count - 1) * 2)
        per_page_budget = max(64, usable // page_count)

        parts: list[str] = []
        leftover = 0
        for page in ranked:
            header = (
                f"### SOURCE_PAGE\n"
                f"page_type: {page.page_type}\n"
                f"source_url: {page.url}\n"
            )
            body = page.text.strip()
            budget = per_page_budget + leftover
            body_budget = max(0, budget - len(header))
            if len(body) <= body_budget:
                used_body = body
                leftover = body_budget - len(body)
            else:
                used_body = body[:body_budget]
                leftover = 0
            parts.append(f"{header}{used_body}")

        combined = "\n\n".join(parts).strip()
        if len(combined) > _MAX_TEXT_CHARS:
            return combined[:_MAX_TEXT_CHARS]
        return combined

    def chunks(
        self,
        *,
        target_items_per_chunk: int = _DEFAULT_TARGET_ITEMS_PER_CHUNK,
        max_chunks: int | None = None,
    ) -> list[str]:
        """Group ok pages into chunks balanced by estimated service-item count.

        Pages are ordered the same way as ``combined_text`` (priority desc, URL).
        Packing uses ``count_price_signals`` rather than character length so each
        chunk tends toward similar AI output size. Oversized dense pages are
        split by paragraph/price-line boundaries, then by price-signal windows
        if still too dense. When ``max_chunks`` is omitted, the cap grows with
        detected price signals so a single huge menu is not remashed into one
        oversized AI request.
        """
        ranked = sorted(
            (page for page in self.pages if page.ok and page.text.strip()),
            key=lambda page: (-page.priority, page.url.lower()),
        )
        if not ranked:
            return []

        units = _build_chunk_units(ranked, target_items_per_chunk=target_items_per_chunk)
        bins = _bin_pack_units(units, target_items_per_chunk=target_items_per_chunk)
        total_signals = sum(unit.signals for unit in units)
        effective_max = (
            max_chunks
            if max_chunks is not None
            else _adaptive_max_chunks(total_signals, target_items_per_chunk)
        )
        bins = _merge_bins_to_limit(bins, max_chunks=effective_max)
        return [_format_units_chunk(group) for group in bins]

    @property
    def has_content(self) -> bool:
        return bool(self.combined_text.strip())

    @property
    def pages_used(self) -> list[str]:
        return [page.url for page in self.pages if page.ok and page.text.strip()]


@dataclass(frozen=True)
class _ChunkUnit:
    body: str
    source_label: str
    page_type: str
    url: str
    signals: int


def _build_chunk_units(
    pages: list[FetchedPage],
    *,
    target_items_per_chunk: int,
) -> list[_ChunkUnit]:
    oversized_threshold = target_items_per_chunk * 1.5
    units: list[_ChunkUnit] = []
    for page in pages:
        text = page.text.strip()
        signals = count_price_signals(text)
        if signals > oversized_threshold:
            parts = _split_oversized_page(text, target_items_per_chunk)
            part_count = len(parts)
            for index, part in enumerate(parts):
                label = (
                    f"{page.url} (part {index + 1}/{part_count})"
                    if part_count > 1
                    else page.url
                )
                units.append(
                    _ChunkUnit(
                        body=part,
                        source_label=label,
                        page_type=page.page_type,
                        url=page.url,
                        signals=count_price_signals(part),
                    )
                )
            continue
        units.append(
            _ChunkUnit(
                body=text,
                source_label=page.url,
                page_type=page.page_type,
                url=page.url,
                signals=signals,
            )
        )
    return units


def _bin_pack_units(
    units: list[_ChunkUnit],
    *,
    target_items_per_chunk: int,
) -> list[list[_ChunkUnit]]:
    bins: list[list[_ChunkUnit]] = []
    current: list[_ChunkUnit] = []
    current_signals = 0
    for unit in units:
        if not current:
            current = [unit]
            current_signals = unit.signals
            continue
        if current_signals + unit.signals > target_items_per_chunk:
            bins.append(current)
            current = [unit]
            current_signals = unit.signals
            continue
        current.append(unit)
        current_signals += unit.signals
    if current:
        bins.append(current)
    return bins


def _merge_bins_to_limit(
    bins: list[list[_ChunkUnit]],
    *,
    max_chunks: int,
) -> list[list[_ChunkUnit]]:
    if max_chunks < 1:
        max_chunks = 1
    while len(bins) > max_chunks:
        last = bins.pop()
        bins[-1] = bins[-1] + last
    return bins


def _adaptive_max_chunks(total_signals: int, target_items_per_chunk: int) -> int:
    """Grow chunk capacity with menu density, within a safe hard cap."""
    target = max(1, int(target_items_per_chunk))
    signals = max(0, int(total_signals))
    needed = max(1, (signals + target - 1) // target)
    return min(
        _DEFAULT_MAX_CHUNKS_CAP,
        max(_DEFAULT_MAX_CHUNKS_FLOOR, needed),
    )


def _split_page_blocks(page_text: str) -> list[str]:
    """Split page text on blank lines, else before lines that carry a price signal."""
    text = page_text or ""
    paragraphs = [part.strip() for part in re.split(r"\n\s*\n", text) if part.strip()]
    if len(paragraphs) > 1:
        return paragraphs

    lines = text.split("\n")
    blocks: list[str] = []
    current: list[str] = []
    for line in lines:
        if current and count_price_signals(line) > 0:
            blocks.append("\n".join(current).strip())
            current = [line]
        else:
            current.append(line)
    if current:
        blocks.append("\n".join(current).strip())
    return [block for block in blocks if block] or ([text.strip()] if text.strip() else [])


def _split_oversized_page(page_text: str, target_items: int) -> list[str]:
    """Split a dense page into parts near ``target_items`` price signals each.

    Falls back to hard price-window splits when paragraph/line packing cannot
    break a bloated block (common for single-page mega menus).
    """
    target = max(1, int(target_items))
    text = (page_text or "").strip()
    if not text:
        return []

    total_signals = count_price_signals(text)
    if total_signals <= target:
        return [text]

    blocks = _split_page_blocks(text)
    parts: list[str] = []
    current: list[str] = []
    current_signals = 0

    def flush() -> None:
        nonlocal current, current_signals
        if not current:
            return
        parts.append("\n\n".join(current))
        current = []
        current_signals = 0

    for block in blocks:
        signals = count_price_signals(block)
        if signals > target:
            flush()
            parts.extend(split_text_by_price_signals(block, target))
            continue
        if not current:
            current = [block]
            current_signals = signals
            continue
        if current_signals + signals > target:
            flush()
            current = [block]
            current_signals = signals
            continue
        current.append(block)
        current_signals += signals
    flush()

    # Final guard: any remaining overloaded part is hard-split by price windows.
    refined: list[str] = []
    for part in parts or [text]:
        if count_price_signals(part) > target:
            refined.extend(split_text_by_price_signals(part, target))
        elif part.strip():
            refined.append(part.strip())
    return refined or [text]


def _format_units_chunk(units: list[_ChunkUnit]) -> str:
    labels = [unit.source_label for unit in units]
    header = f"[SOURCE_PAGES: {', '.join(labels)}]\n"
    blocks: list[str] = []
    for unit in units:
        blocks.append(
            "### SOURCE_PAGE\n"
            f"page_type: {unit.page_type}\n"
            f"source_url: {unit.url}\n"
            f"{unit.body}"
        )
    return header + "\n\n".join(blocks)


def _format_page_chunk(pages: list[FetchedPage]) -> str:
    """Legacy helper kept for tests/callers that format full pages."""
    return _format_units_chunk(
        [
            _ChunkUnit(
                body=page.text.strip(),
                source_label=page.url,
                page_type=page.page_type,
                url=page.url,
                signals=count_price_signals(page.text),
            )
            for page in pages
        ]
    )


ProgressCallback = Callable[[dict[str, Any]], None]


def clear_crawl_cache() -> None:
    """Clear in-memory crawl cache (for tests)."""
    _cache.clear()


def discover_salon_knowledge(root_url: str, *, client: httpx.Client | None = None) -> DiscoveryResult:
    """Stage 1: find candidate service/menu pages without deep crawling yet."""
    normalized = _normalize_url(root_url)
    if not normalized:
        return DiscoveryResult(root_url=root_url, warnings=["Invalid website URL"])

    try:
        _assert_safe_url(normalized)
    except UnsafeHostError:
        logger.info("Blocked unsafe website root host for URL=%s", normalized)
        return DiscoveryResult(
            root_url=root_url,
            warnings=["Unable to read website"],
        )

    owns_client = client is None
    if client is None:
        client = _make_http_client()

    warnings: list[str] = []
    deferred: list[str] = []
    pdf_menus: list[str] = []
    candidates: dict[str, CandidateUrl] = {}

    try:
        disallowed_prefixes = _load_robots_disallow_prefixes(client, normalized)
        if _path_disallowed(normalized, disallowed_prefixes):
            warnings.append("robots.txt disallows the website root")
            return DiscoveryResult(root_url=normalized, warnings=warnings)

        root_response = _safe_get(client, normalized)
        root_html = root_response.text if root_response is not None else ""
        root_text = _html_to_text(root_html) if root_html else ""

        candidates[_url_dedupe_key(normalized)] = CandidateUrl(
            url=normalized,
            page_type="home",
            source="root",
            priority=_PAGE_TYPE_PRIORITY["home"],
        )

        for url in _parse_sitemap_candidates(client, normalized):
            if _path_disallowed(url, disallowed_prefixes):
                continue
            _add_candidate(candidates, url, source="sitemap")

        for url, page_type in _parse_nav_candidates(normalized, root_html):
            if _path_disallowed(url, disallowed_prefixes):
                continue
            _add_candidate(candidates, url, source="nav", page_type=page_type)

        pdf_menus.extend(_find_pdf_links(normalized, root_html))
        if pdf_menus:
            deferred.append("pdf_menu_detected")
            warnings.append(
                f"Found {len(pdf_menus)} PDF menu candidate(s); PDF extraction deferred"
            )

        widget_hits = _detect_booking_widget_signals(root_html)
        if widget_hits:
            deferred.append("booking_widget_detected")
            warnings.append(
                "Third-party booking widget detected; widget adapters deferred "
                f"({', '.join(widget_hits)})"
            )

        requires_js = _looks_like_spa(root_html, root_text)
        if requires_js:
            deferred.append("requires_js_rendering")
            warnings.append(
                "Homepage looks JS-heavy; headless rendering deferred to a later release"
            )

        # Collect heuristic paths without applying the final cap yet.
        for path in _HEURISTIC_PATHS:
            candidate = _normalize_url(urljoin(normalized, path))
            if not candidate or _path_disallowed(candidate, disallowed_prefixes):
                continue
            key = _url_dedupe_key(candidate)
            if key in candidates:
                continue
            if _head_ok(client, candidate):
                _add_candidate(candidates, candidate, source="heuristic")

        total_before_cap = len(candidates)
        ranked = _select_candidates_with_cap(list(candidates.values()))

        return DiscoveryResult(
            root_url=normalized,
            candidate_pages=ranked,
            pdf_menus=pdf_menus,
            warnings=warnings,
            requires_js_rendering=requires_js,
            deferred_signals=deferred,
            total_candidates_before_cap=total_before_cap,
        )
    finally:
        if owns_client:
            client.close()

def fetch_salon_knowledge(
    root_url: str,
    *,
    on_progress: ProgressCallback | None = None,
) -> KnowledgeFetchResult | None:
    """Discovery + Tier-1 static HTML fetch + merge-ready page texts."""
    normalized = _normalize_url(root_url)
    if not normalized:
        return None

    now = time.monotonic()
    cached = _cache.get(normalized)
    if cached is not None:
        cached_at, cached_result = cached
        if now - cached_at < _CACHE_TTL_SECONDS:
            if on_progress is not None:
                on_progress({"type": "cache_hit", "url": normalized})
            return KnowledgeFetchResult(
                root_url=cached_result.root_url,
                pages=list(cached_result.pages),
                warnings=list(cached_result.warnings),
            )

    try:
        _assert_safe_url(normalized)
    except UnsafeHostError:
        logger.info("Blocked unsafe website host for fetch URL=%s", normalized)
        return None

    try:
        with _make_http_client() as client:
            discovery = discover_salon_knowledge(normalized, client=client)
            if on_progress is not None:
                on_progress(
                    {
                        "type": "discovery_done",
                        "candidates": len(discovery.candidate_pages),
                        "total_before_cap": discovery.total_candidates_before_cap,
                        "warnings": list(discovery.warnings),
                        "deferred": list(discovery.deferred_signals),
                    }
                )

            if not discovery.candidate_pages:
                return None

            pages: list[FetchedPage] = []
            merged_contact: PageContact | None = None
            total = len(discovery.candidate_pages)
            for index, candidate in enumerate(discovery.candidate_pages, start=1):
                if on_progress is not None:
                    on_progress(
                        {
                            "type": "fetch_page",
                            "url": candidate.url,
                            "index": index,
                            "total": total,
                            "status": "fetching",
                            "likely_js_rendered": False,
                        }
                    )
                response = _safe_get(client, candidate.url)
                if response is None:
                    pages.append(
                        FetchedPage(
                            url=candidate.url,
                            page_type=candidate.page_type,
                            text="",
                            ok=False,
                            priority=candidate.priority,
                        )
                    )
                    if on_progress is not None:
                        on_progress(
                            {
                                "type": "fetch_page",
                                "url": candidate.url,
                                "index": index,
                                "total": total,
                                "status": "failed",
                                "likely_js_rendered": False,
                            }
                        )
                    continue

                html = response.text
                text, page_contact = _html_to_text_and_contact(html)
                merged_contact = _merge_page_contact(merged_contact, page_contact)
                likely_js = len(text.strip()) < 300 and _looks_like_spa(html, text)
                if likely_js:
                    logger.info(
                        "Page looks JS-rendered with little static text: %s",
                        candidate.url,
                    )
                ok = bool(text.strip())
                pages.append(
                    FetchedPage(
                        url=str(response.url),
                        page_type=candidate.page_type,
                        text=text,
                        ok=ok,
                        priority=candidate.priority + min(text.count("$") * 2, 40),
                        likely_js_rendered=likely_js,
                    )
                )
                if on_progress is not None:
                    on_progress(
                        {
                            "type": "fetch_page",
                            "url": candidate.url,
                            "index": index,
                            "total": total,
                            "status": "ok" if ok else "failed",
                            "likely_js_rendered": likely_js,
                        }
                    )

            result = KnowledgeFetchResult(
                root_url=normalized,
                pages=pages,
                warnings=list(discovery.warnings),
                contact=merged_contact,
            )
            if not result.has_content:
                return KnowledgeFetchResult(
                    root_url=normalized,
                    pages=pages,
                    warnings=[*discovery.warnings, "No usable text extracted from pages"],
                    contact=merged_contact,
                )

            _cache[normalized] = (now, result)
            return result
    except Exception:
        logger.warning("SKAE fetch failed for %s", normalized, exc_info=True)
        return None


# Backwards-compatible name used by older imports/tests.
def crawl_website(
    website_url: str,
    *,
    on_progress: ProgressCallback | None = None,
) -> KnowledgeFetchResult | None:
    return fetch_salon_knowledge(website_url, on_progress=on_progress)


def _select_candidates_with_cap(candidates: list[CandidateUrl]) -> list[CandidateUrl]:
    """Rank candidates deterministically and apply the discovery cap.

    When enough substantive service/menu pages exist to fill the cap, soft
    pages (home/about) are dropped first so they do not crowd out menus.
    Ties break by URL for stable results across runs.
    """
    substantive = [c for c in candidates if c.page_type in _SUBSTANTIVE_PAGE_TYPES]
    pool = list(candidates)
    if len(substantive) >= _MAX_CANDIDATE_PAGES:
        pool = [c for c in candidates if c.page_type not in _SOFT_PAGE_TYPES]
        if not pool:
            pool = list(candidates)

    return sorted(
        pool,
        key=lambda item: (-item.priority, item.url.lower()),
    )[:_MAX_CANDIDATE_PAGES]


def _add_candidate(
    candidates: dict[str, CandidateUrl],
    url: str,
    *,
    source: Literal["root", "sitemap", "nav", "heuristic"],
    page_type: str | None = None,
) -> None:
    normalized = _normalize_url(url)
    if not normalized:
        return
    key = _url_dedupe_key(normalized)
    inferred = page_type or _infer_page_type(normalized)
    priority = _PAGE_TYPE_PRIORITY.get(inferred, _PAGE_TYPE_PRIORITY["other"])
    if source == "sitemap":
        priority += 15
    elif source == "nav":
        priority += 10
    elif source == "heuristic":
        priority += 5

    existing = candidates.get(key)
    if existing is None or priority > existing.priority:
        candidates[key] = CandidateUrl(
            url=normalized,
            page_type=inferred,
            source=source,
            priority=priority,
        )


def _infer_page_type(url: str) -> str:
    path = urlparse(url).path.lower()
    if any(token in path for token in ("pricing", "price", "rates", "pricelist")):
        return "pricing"
    if "treatment" in path:
        return "treatments"
    if "menu" in path:
        return "menu"
    if "service" in path:
        return "services"
    if any(token in path for token in ("contact", "location", "find-us", "findus")):
        return "contact"
    if "about" in path:
        return "about"
    if path in ("", "/"):
        return "home"
    return "other"


def _normalize_url(url: str) -> str | None:
    raw = (url or "").strip()
    if not raw:
        return None
    if not raw.startswith(("http://", "https://")):
        if "://" in raw:
            return None
        raw = f"https://{raw}"
    parsed = urlparse(raw)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return None
    hostname = (parsed.hostname or "").strip().lower()
    if not hostname:
        return None
    # Allow IP literals through; host safety is enforced separately.
    try:
        ipaddress.ip_address(hostname)
    except ValueError:
        # Reject single-label hosts such as "localhost" or "not-a-url".
        if "." not in hostname:
            return None
    return urlunparse(parsed._replace(fragment=""))


def _is_blocked_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_reserved
        or ip.is_multicast
        or ip.is_unspecified
    ):
        return True
    for network in _BLOCKED_NETWORKS:
        if ip in network:
            return True
    return False


def _is_safe_host(hostname: str) -> bool:
    """Return True only when every resolved address is a public internet IP."""
    host = (hostname or "").strip().lower()
    if host.startswith("[") and host.endswith("]"):
        host = host[1:-1]
    if not host:
        return False

    try:
        literal = ipaddress.ip_address(host)
    except ValueError:
        literal = None

    if literal is not None:
        return not _is_blocked_ip(literal)

    try:
        addrinfos = socket.getaddrinfo(host, None)
    except OSError:
        logger.info("DNS resolution failed for crawl host=%s", host)
        return False

    if not addrinfos:
        return False

    saw_address = False
    for info in addrinfos:
        sockaddr = info[4]
        if not sockaddr:
            continue
        try:
            ip = ipaddress.ip_address(sockaddr[0])
        except ValueError:
            return False
        saw_address = True
        if _is_blocked_ip(ip):
            logger.info(
                "Crawl host %s resolved to blocked address %s",
                host,
                ip,
            )
            return False
    return saw_address


def _assert_safe_url(url: str) -> None:
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise UnsafeHostError("unsupported URL scheme")
    hostname = parsed.hostname or ""
    if not _is_safe_host(hostname):
        raise UnsafeHostError("host is not a public internet address")


def _ssrf_request_hook(request: httpx.Request) -> None:
    """Block every outbound request (including redirect hops) to unsafe hosts."""
    host = request.url.host
    if not host or not _is_safe_host(host):
        logger.info(
            "Blocked SSRF crawl request method=%s host=%s",
            request.method,
            host,
        )
        raise UnsafeHostError("request target is not a public internet address")


def _make_http_client(**kwargs: Any) -> httpx.Client:
    hooks = dict(kwargs.pop("event_hooks", None) or {})
    request_hooks = list(hooks.get("request", []))
    request_hooks.insert(0, _ssrf_request_hook)
    hooks["request"] = request_hooks
    return httpx.Client(
        timeout=_PAGE_TIMEOUT_SECONDS,
        follow_redirects=True,
        max_redirects=_MAX_REDIRECTS,
        headers={"User-Agent": _USER_AGENT},
        event_hooks=hooks,
        **kwargs,
    )


def _url_dedupe_key(url: str) -> str:
    parsed = urlparse(url)
    host = parsed.netloc.lower().removeprefix("www.")
    path = parsed.path.rstrip("/") or "/"
    return f"{host}{path}"


def _same_host(root_url: str, candidate_url: str) -> bool:
    root = urlparse(root_url).netloc.lower().removeprefix("www.")
    candidate = urlparse(candidate_url).netloc.lower().removeprefix("www.")
    return bool(root) and root == candidate


def _safe_get(client: httpx.Client, url: str) -> httpx.Response | None:
    try:
        _assert_safe_url(url)
        response = client.get(url)
        response.raise_for_status()
        content_type = response.headers.get("content-type", "")
        if content_type and "html" not in content_type.lower() and "xml" not in content_type.lower():
            return None
        return response
    except UnsafeHostError:
        logger.info("Blocked unsafe GET %s", url)
        return None
    except Exception:
        logger.info("Failed GET %s", url, exc_info=True)
        return None


def _head_ok(client: httpx.Client, url: str) -> bool:
    try:
        _assert_safe_url(url)
        response = client.head(url, timeout=_HEAD_TIMEOUT_SECONDS)
        if response.status_code == 405:
            get_response = client.get(url, timeout=_HEAD_TIMEOUT_SECONDS)
            return get_response.status_code < 400
        return response.status_code < 400
    except UnsafeHostError:
        logger.info("Blocked unsafe HEAD %s", url)
        return False
    except Exception:
        return False


def _load_robots_disallow_prefixes(client: httpx.Client, root_url: str) -> list[str]:
    parsed = urlparse(root_url)
    robots_url = f"{parsed.scheme}://{parsed.netloc}/robots.txt"
    try:
        _assert_safe_url(robots_url)
        response = client.get(robots_url, timeout=3.0)
        if response.status_code >= 400:
            return []
        prefixes: list[str] = []
        current_is_star = False
        for line in response.text.splitlines():
            stripped = line.strip()
            lower = stripped.lower()
            if lower.startswith("user-agent:"):
                current_is_star = stripped.split(":", 1)[1].strip() == "*"
            elif current_is_star and lower.startswith("disallow:"):
                path = stripped.split(":", 1)[1].strip()
                if path:
                    prefixes.append(path)
        return prefixes
    except UnsafeHostError:
        logger.info("Blocked unsafe robots.txt fetch for %s", robots_url)
        return []
    except Exception:
        return []


def _path_disallowed(url: str, prefixes: list[str]) -> bool:
    path = urlparse(url).path or "/"
    for prefix in prefixes:
        if prefix == "/":
            return True
        if prefix and path.startswith(prefix):
            return True
    return False


def _parse_sitemap_candidates(client: httpx.Client, root_url: str) -> list[str]:
    parsed = urlparse(root_url)
    sitemap_urls = [
        f"{parsed.scheme}://{parsed.netloc}/sitemap.xml",
        f"{parsed.scheme}://{parsed.netloc}/sitemap_index.xml",
    ]
    found: list[str] = []
    for sitemap_url in sitemap_urls:
        response = _safe_get(client, sitemap_url)
        if response is None:
            continue
        try:
            root = ET.fromstring(response.text)
        except ET.ParseError:
            continue
        tag = root.tag.lower()
        locs: list[str] = []
        if tag.endswith("sitemapindex"):
            for loc in root.findall(".//{*}loc"):
                if not loc.text:
                    continue
                child_url = _normalize_url(loc.text.strip())
                if not child_url or not _same_host(root_url, child_url):
                    logger.info(
                        "Skipping off-host or invalid sitemap child loc=%s",
                        (loc.text or "").strip(),
                    )
                    continue
                try:
                    _assert_safe_url(child_url)
                except UnsafeHostError:
                    logger.info("Blocked unsafe sitemap child URL=%s", child_url)
                    continue
                child = _safe_get(client, child_url)
                if child is None:
                    continue
                try:
                    child_root = ET.fromstring(child.text)
                except ET.ParseError:
                    continue
                for child_loc in child_root.findall(".//{*}loc"):
                    if child_loc.text:
                        locs.append(child_loc.text.strip())
        else:
            for loc in root.findall(".//{*}loc"):
                if loc.text:
                    locs.append(loc.text.strip())

        for loc in locs:
            if not _same_host(root_url, loc):
                continue
            path = urlparse(loc).path.lower()
            if any(keyword in path for keyword in _PATH_KEYWORDS):
                found.append(loc)
        if found:
            break
    return found


def _parse_nav_candidates(root_url: str, html: str) -> list[tuple[str, str]]:
    soup = BeautifulSoup(html or "", "html.parser")
    found: list[tuple[str, str]] = []
    for anchor in soup.find_all("a", href=True):
        href = str(anchor.get("href") or "").strip()
        if not href or href.startswith(("#", "mailto:", "tel:", "javascript:")):
            continue
        absolute = _normalize_url(urljoin(root_url, href))
        if not absolute or not _same_host(root_url, absolute):
            continue
        link_text = anchor.get_text(" ", strip=True).lower()
        path = urlparse(absolute).path.lower()
        text_hit = any(keyword in link_text for keyword in _NAV_TEXT_KEYWORDS)
        path_hit = any(keyword in path for keyword in _PATH_KEYWORDS)
        if not text_hit and not path_hit:
            continue
        found.append((absolute, _infer_page_type(absolute)))
    return found


def _find_pdf_links(root_url: str, html: str) -> list[str]:
    soup = BeautifulSoup(html or "", "html.parser")
    pdfs: list[str] = []
    for anchor in soup.find_all("a", href=True):
        href = str(anchor.get("href") or "").strip()
        absolute = _normalize_url(urljoin(root_url, href))
        if not absolute:
            continue
        if absolute.lower().endswith(".pdf"):
            pdfs.append(absolute)
    seen: set[str] = set()
    unique: list[str] = []
    for pdf in pdfs:
        if pdf in seen:
            continue
        seen.add(pdf)
        unique.append(pdf)
    return unique


def _detect_booking_widget_signals(html: str) -> list[str]:
    lower = (html or "").lower()
    signals = {
        "vagaro": "vagaro.com",
        "fresha": "fresha.com",
        "booksy": "booksy.com",
        "mindbody": "mindbodyonline.com",
        "square": "squareup.com/appointments",
        "schedulicity": "schedulicity.com",
        "glossgenius": "glossgenius.com",
        "acuity": "acuityscheduling.com",
        "booker": "booker.com",
    }
    return [name for name, needle in signals.items() if needle in lower]


def _looks_like_spa(html: str, text: str) -> bool:
    if len((text or "").strip()) >= 300:
        return False
    lower = (html or "").lower()
    return bool(
        re.search(r'<div[^>]+id=["\'](?:root|app|__next)["\']', lower)
        and "<script" in lower
    )


def _html_to_text(html: str) -> str:
    text, _ = _html_to_text_and_contact(html)
    return text


def _html_to_text_and_contact(html: str) -> tuple[str, PageContact]:
    """Return menu/body text plus contact facts extracted out-of-band.

    Contact/footer content is intentionally NOT embedded into every page body.
    Those blocks used to consume the shared merge budget and truncate services.
    """
    soup = BeautifulSoup(html or "", "html.parser")
    contact = _contact_from_json_ld(soup)

    footer_chunks: list[str] = []
    for footer in soup.find_all("footer"):
        footer_chunks.append(footer.get_text(separator="\n"))

    # Drop chrome; keep body focused on services/menu copy.
    for tag in soup(["script", "style", "noscript", "svg", "nav", "footer"]):
        tag.decompose()

    body_text = _normalize_visible_text(soup.get_text(separator="\n"))
    footer_text = _normalize_visible_text("\n".join(footer_chunks))
    contact = _enrich_contact_from_text(
        contact,
        "\n".join([footer_text, body_text[:2500]]),
    )
    return body_text, contact


def _normalize_visible_text(text: str) -> str:
    lines = [re.sub(r"\s+", " ", line).strip() for line in (text or "").splitlines()]
    return "\n".join(line for line in lines if line)


def _merge_page_contact(
    current: PageContact | None,
    incoming: PageContact | None,
) -> PageContact | None:
    if current is None:
        return incoming
    if incoming is None:
        return current
    return PageContact(
        business_name=current.business_name or incoming.business_name,
        phone=current.phone or incoming.phone,
        address=current.address or incoming.address,
    )


def _contact_from_json_ld(soup: BeautifulSoup) -> PageContact:
    import json

    names: list[str] = []
    phones: list[str] = []
    addresses: list[str] = []

    for script in soup.find_all("script"):
        script_type = (script.get("type") or "").lower()
        if "ld+json" not in script_type:
            continue
        raw = (script.string or script.get_text() or "").strip()
        if not raw:
            continue
        try:
            payload = json.loads(raw)
        except Exception:
            continue
        for node in _walk_json_ld(payload):
            if not isinstance(node, dict):
                continue
            types = node.get("@type")
            type_names = (
                [types]
                if isinstance(types, str)
                else [item for item in types if isinstance(item, str)]
                if isinstance(types, list)
                else []
            )
            lowered = {name.lower() for name in type_names}
            interesting = lowered & {
                "localbusiness",
                "hairsalon",
                "beautysalon",
                "healthandbeautybusiness",
                "organization",
                "store",
            }
            if not interesting and "address" not in node and "telephone" not in node:
                continue
            name = node.get("name")
            if isinstance(name, str) and name.strip():
                names.append(name.strip())
            phone = node.get("telephone") or node.get("phone")
            if isinstance(phone, str) and phone.strip():
                phones.append(phone.strip())
            address = _format_postal_address(node.get("address"))
            if address:
                addresses.append(address)

    return PageContact(
        business_name=names[0] if names else None,
        phone=phones[0] if phones else None,
        address=addresses[0] if addresses else None,
    )


def _walk_json_ld(payload: Any) -> list[Any]:
    if isinstance(payload, list):
        nodes: list[Any] = []
        for item in payload:
            nodes.extend(_walk_json_ld(item))
        return nodes
    if not isinstance(payload, dict):
        return []
    nodes = [payload]
    graph = payload.get("@graph")
    if isinstance(graph, list):
        for item in graph:
            nodes.extend(_walk_json_ld(item))
    return nodes


def _format_postal_address(value: Any) -> str | None:
    if isinstance(value, str):
        cleaned = value.strip()
        return cleaned or None
    if not isinstance(value, dict):
        return None
    parts = [
        value.get("streetAddress"),
        value.get("addressLocality"),
        value.get("addressRegion"),
        value.get("postalCode"),
    ]
    cleaned = [str(part).strip() for part in parts if isinstance(part, str) and part.strip()]
    if not cleaned:
        return None
    # "street, city, region postal"
    if len(cleaned) >= 3:
        head = ", ".join(cleaned[:-1])
        return f"{head} {cleaned[-1]}".strip()
    return ", ".join(cleaned)


_PHONE_RE = re.compile(
    r"(?:\+?1[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}"
)
_STREET_ADDRESS_RE = re.compile(
    r"\b\d{1,6}\s+[A-Za-z0-9][A-Za-z0-9.'\- ]{1,60}\b"
    r"(?:Street|St\.?|Avenue|Ave\.?|Road|Rd\.?|Boulevard|Blvd\.?|"
    r"Drive|Dr\.?|Lane|Ln\.?|Way|Court|Ct\.?|Place|Pl\.?|"
    r"Terrace|Ter\.?|Circle|Cir\.?|Highway|Hwy\.?)\b"
    r"(?:[^\n,]{0,40},\s*[A-Za-z .'-]{2,40},\s*[A-Z]{2}(?:\s+\d{5}(?:-\d{4})?)?)?",
    re.IGNORECASE,
)


def _enrich_contact_from_text(contact: PageContact, text: str) -> PageContact:
    phone = contact.phone
    address = contact.address
    if not phone:
        match = _PHONE_RE.search(text or "")
        if match:
            phone = match.group(0).strip()
    if not address:
        # Street/city/state often sit on separate lines (e.g. <br>-separated
        # footer blocks); flatten line breaks to commas so the regex's
        # comma-delimited city/state group can still match across them.
        flattened = re.sub(r",?\s*\n+\s*", ", ", text or "")
        match = _STREET_ADDRESS_RE.search(flattened)
        if match:
            address = re.sub(r"\s+", " ", match.group(0)).strip(" ,")
    if phone == contact.phone and address == contact.address:
        return contact
    return PageContact(
        business_name=contact.business_name,
        phone=phone,
        address=address,
    )
