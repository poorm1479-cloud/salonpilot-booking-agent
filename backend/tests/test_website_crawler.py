from __future__ import annotations

import socket
from contextlib import contextmanager
from collections.abc import Iterator
from unittest.mock import patch

import httpx
import pytest

from app.db.website_crawler import (
    FetchedPage,
    KnowledgeFetchResult,
    _is_safe_host,
    _normalize_url,
    _parse_sitemap_candidates,
    _split_oversized_page,
    clear_crawl_cache,
    discover_salon_knowledge,
    fetch_salon_knowledge,
)
from app.core.text_signals import count_price_signals


# Public IP returned by mocked DNS for non-literal hostnames in unit tests.
_PUBLIC_DNS_IP = "93.184.216.34"


@pytest.fixture(autouse=True)
def _clear_cache() -> None:
    clear_crawl_cache()
    yield
    clear_crawl_cache()


def _fake_getaddrinfo(host: str, *args, **kwargs):
    try:
        import ipaddress

        ipaddress.ip_address(host)
        return [(socket.AF_INET, socket.SOCK_STREAM, 0, "", (host, 0))]
    except ValueError:
        return [(socket.AF_INET, socket.SOCK_STREAM, 0, "", (_PUBLIC_DNS_IP, 0))]


def _html_response(url: str, html: str, status_code: int = 200) -> httpx.Response:
    request = httpx.Request("GET", url)
    return httpx.Response(
        status_code,
        request=request,
        text=html,
        headers={"content-type": "text/html"},
    )


def _xml_response(url: str, xml: str) -> httpx.Response:
    request = httpx.Request("GET", url)
    return httpx.Response(
        200,
        request=request,
        text=xml,
        headers={"content-type": "application/xml"},
    )


@contextmanager
def _patch_client(transport: httpx.MockTransport) -> Iterator[None]:
    real_client = httpx.Client

    def factory(*_args, **kwargs):
        kwargs = dict(kwargs)
        kwargs["transport"] = transport
        return real_client(*_args, **kwargs)

    with (
        patch("app.db.website_crawler.httpx.Client", side_effect=factory),
        patch("app.db.website_crawler.socket.getaddrinfo", side_effect=_fake_getaddrinfo),
    ):
        yield


def test_discover_and_fetch_nav_service_page() -> None:
    root = "https://example-salon.test/"
    services = "https://example-salon.test/services"
    home_html = """
    <html><body>
      <nav><a href="/services">Services</a></nav>
      <h1>Glow Salon</h1>
      <p>Welcome downtown salon with friendly staff and bright chairs near the window.</p>
      <p>We love color, cuts, and weekend bridal parties for local clients every week.</p>
    </body></html>
    """
    services_html = """
    <html><body>
      <h2>Haircut $40</h2>
      <p>Classic cut 45 minutes</p>
      <h2>Color $120</h2>
    </body></html>
    """

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.endswith("/robots.txt"):
            return httpx.Response(404, request=request, text="missing")
        if url.endswith("/sitemap.xml") or url.endswith("/sitemap_index.xml"):
            return httpx.Response(404, request=request, text="missing")
        if request.method == "HEAD":
            return httpx.Response(404, request=request)
        if url.rstrip("/") == root.rstrip("/"):
            return _html_response(url, home_html)
        if url.rstrip("/") == services.rstrip("/"):
            return _html_response(url, services_html)
        return httpx.Response(404, request=request, text="missing")

    transport = httpx.MockTransport(handler)
    progress: list[dict] = []
    with _patch_client(transport):
        result = fetch_salon_knowledge(root, on_progress=progress.append)

    assert result is not None
    assert result.has_content
    assert "Haircut" in result.combined_text
    assert any(item.get("type") == "discovery_done" for item in progress)
    assert any(item.get("type") == "fetch_page" for item in progress)


def test_discover_uses_sitemap_keywords() -> None:
    root = "https://example-salon.test/"
    menu = "https://example-salon.test/menu"
    home_html = "<html><body><p>Home only.</p></body></html>"
    sitemap = f"""<?xml version="1.0"?>
    <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <url><loc>{menu}</loc></url>
      <url><loc>https://example-salon.test/contact</loc></url>
    </urlset>
    """
    menu_html = "<html><body><p>Men's cut $35 Women's cut $55</p></body></html>"

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.endswith("/robots.txt"):
            return httpx.Response(404, request=request, text="missing")
        if url.endswith("/sitemap.xml"):
            return _xml_response(url, sitemap)
        if url.endswith("/sitemap_index.xml"):
            return httpx.Response(404, request=request, text="missing")
        if request.method == "HEAD":
            return httpx.Response(404, request=request)
        if url.rstrip("/") == root.rstrip("/"):
            return _html_response(url, home_html)
        if url.rstrip("/") == menu.rstrip("/"):
            return _html_response(url, menu_html)
        return httpx.Response(404, request=request, text="missing")

    transport = httpx.MockTransport(handler)
    with _patch_client(transport):
        discovery = discover_salon_knowledge(root)
        result = fetch_salon_knowledge(root)

    assert any(c.url.rstrip("/") == menu.rstrip("/") for c in discovery.candidate_pages)
    assert result is not None
    assert "Men's cut" in result.combined_text


def test_does_not_follow_external_booking_hosts_in_phase1() -> None:
    root = "https://example-salon.test/"
    home_html = """
    <html><body>
      <a href="https://go.booker.com/location/x/service-menu">BOOK NOW</a>
      <p>Salon home copy repeated to exceed short-body threshold for local clients nearby.</p>
      <p>More marketing text about atmosphere, hospitality, and weekend availability.</p>
    </body></html>
    """

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.endswith("/robots.txt"):
            return httpx.Response(404, request=request, text="missing")
        if "sitemap" in url:
            return httpx.Response(404, request=request, text="missing")
        if "booker.com" in url:
            return httpx.Response(500, request=request, text="should-not-fetch")
        if request.method == "HEAD":
            return httpx.Response(404, request=request)
        return _html_response(url, home_html)

    transport = httpx.MockTransport(handler)
    with _patch_client(transport):
        result = fetch_salon_knowledge(root)

    assert result is not None
    assert all("booker.com" not in page.url for page in result.pages)


def test_widget_signal_is_deferred_warning() -> None:
    root = "https://example-salon.test/"
    home_html = """
    <html><body>
      <script src="https://www.fresha.com/widget.js"></script>
      <p>Local salon homepage with enough body text for Tier-1 parsing and onboarding demos.</p>
      <p>We provide cuts, color, and treatments with transparent communication for every guest.</p>
    </body></html>
    """

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.endswith("/robots.txt") or "sitemap" in url:
            return httpx.Response(404, request=request, text="missing")
        if request.method == "HEAD":
            return httpx.Response(404, request=request)
        return _html_response(url, home_html)

    transport = httpx.MockTransport(handler)
    with _patch_client(transport):
        discovery = discover_salon_knowledge(root)

    assert "booking_widget_detected" in discovery.deferred_signals
    assert any("widget" in warning.lower() for warning in discovery.warnings)


def test_invalid_url() -> None:
    assert fetch_salon_knowledge("") is None
    assert fetch_salon_knowledge("not-a-url") is None
    assert fetch_salon_knowledge("://bad") is None


def test_combined_text_keeps_all_pages_under_budget() -> None:
    from app.db import website_crawler as crawler
    from app.db.website_crawler import FetchedPage, KnowledgeFetchResult

    original_max = crawler._MAX_TEXT_CHARS
    crawler._MAX_TEXT_CHARS = 500
    try:
        pages = [
            FetchedPage(
                url=f"https://example-salon.test/page-{index}",
                page_type="services",
                text=("SERVICE-%s " % index) * 80,
                ok=True,
                priority=100 - index,
            )
            for index in range(5)
        ]
        result = KnowledgeFetchResult(root_url="https://example-salon.test/", pages=pages)
        combined = result.combined_text
        for index in range(5):
            assert f"SERVICE-{index}" in combined
            assert f"https://example-salon.test/page-{index}" in combined
        assert len(combined) <= 500
    finally:
        crawler._MAX_TEXT_CHARS = original_max


def test_discover_records_total_candidates_before_cap() -> None:
    from app.db import website_crawler as crawler

    root = "https://example-salon.test/"
    original_max = crawler._MAX_CANDIDATE_PAGES
    crawler._MAX_CANDIDATE_PAGES = 3

    links = "".join(
        f'<a href="/services-{i}">Services {i}</a>' for i in range(6)
    )
    home_html = f"<html><body><nav>{links}</nav><p>Home</p></body></html>"

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url.endswith("/robots.txt") or "sitemap" in url:
            return httpx.Response(404, request=request, text="missing")
        if request.method == "HEAD":
            return httpx.Response(404, request=request)
        return _html_response(url, home_html)

    try:
        transport = httpx.MockTransport(handler)
        with _patch_client(transport):
            discovery = discover_salon_knowledge(root)
        assert discovery.total_candidates_before_cap > crawler._MAX_CANDIDATE_PAGES
        assert len(discovery.candidate_pages) == crawler._MAX_CANDIDATE_PAGES
        assert discovery.total_candidates_before_cap >= len(discovery.candidate_pages)
    finally:
        crawler._MAX_CANDIDATE_PAGES = original_max


def test_chunks_packs_zero_signal_pages_together() -> None:
    pages = [
        FetchedPage(
            url=f"https://example.test/p{i}",
            page_type="about",
            text="welcome text " * 50,
            ok=True,
            priority=100 - i,
        )
        for i in range(3)
    ]
    result = KnowledgeFetchResult(root_url="https://example.test/", pages=pages)
    chunks = result.chunks(target_items_per_chunk=15, max_chunks=10)
    assert len(chunks) == 1
    joined = "\n".join(chunks)
    for i in range(3):
        assert f"https://example.test/p{i}" in joined
    assert chunks[0].startswith("[SOURCE_PAGES:")


def test_chunks_splits_dense_page_by_price_signals() -> None:
    dense_lines = [f"Service {i} ${20 + i}" for i in range(45)]
    sparse_pages = [
        FetchedPage(
            url=f"https://example.test/sparse-{i}",
            page_type="about",
            text=f"About copy {i} with no prices",
            ok=True,
            priority=10 - i,
        )
        for i in range(4)
    ]
    dense = FetchedPage(
        url="https://example.test/menu",
        page_type="services",
        text="\n\n".join(dense_lines),
        ok=True,
        priority=100,
    )
    result = KnowledgeFetchResult(
        root_url="https://example.test/",
        pages=[dense, *sparse_pages],
    )
    chunks = result.chunks(target_items_per_chunk=15, max_chunks=10)
    # Dense page alone needs ~3 parts at target 15; sparse pages may attach.
    assert len(chunks) >= 3
    assert any("(part " in chunk for chunk in chunks)
    signals = [count_price_signals(chunk) for chunk in chunks]
    assert max(signals) <= 30  # no single chunk keeps the full dense page
    assert sum(signals) == 45


def test_split_oversized_page_near_target_and_preserves_text() -> None:
    lines = [f"Item {i} ${10 + i}" for i in range(50)]
    text = "\n\n".join(lines)
    parts = _split_oversized_page(text, target_items=15)
    assert 3 <= len(parts) <= 5
    for part in parts:
        signals = count_price_signals(part)
        assert 1 <= signals <= 20
    assert sum(count_price_signals(part) for part in parts) == 50
    # Reconstructing with the same separator preserves full content.
    joined = "\n\n".join(parts)
    for line in lines:
        assert line in joined


def test_split_oversized_single_page_menu_without_blank_lines() -> None:
    """Mega menus often extract as one newline-separated block, not paragraphs."""
    lines = [f"Service {i} ${20 + (i % 40)}" for i in range(120)]
    text = "\n".join(lines)
    parts = _split_oversized_page(text, target_items=20)
    assert len(parts) >= 5
    assert all(count_price_signals(part) <= 20 for part in parts)
    assert sum(count_price_signals(part) for part in parts) == 120


def test_split_oversized_hard_splits_single_dense_line() -> None:
    text = " · ".join(f"Cut{i} ${30 + i}" for i in range(60))
    parts = _split_oversized_page(text, target_items=20)
    assert len(parts) == 3
    assert sum(count_price_signals(part) for part in parts) == 60


def test_chunks_adaptive_max_keeps_dense_single_page_split() -> None:
    dense_lines = [f"Service {i} ${20 + (i % 50)}" for i in range(200)]
    result = KnowledgeFetchResult(
        root_url="https://example.test/",
        pages=[
            FetchedPage(
                url="https://example.test/menu",
                page_type="services",
                text="\n".join(dense_lines),
                ok=True,
                priority=100,
            )
        ],
    )
    # Adaptive max should keep ~20 signals/chunk instead of remashing into 10.
    chunks = result.chunks(target_items_per_chunk=20, max_chunks=None)
    assert len(chunks) >= 10
    assert max(count_price_signals(chunk) for chunk in chunks) <= 25
    assert sum(count_price_signals(chunk) for chunk in chunks) == 200


def test_chunks_clamps_to_max_chunks() -> None:
    pages = [
        FetchedPage(
            url=f"https://example.test/p{i}",
            page_type="services",
            text="\n\n".join(f"Svc {j} ${j + 5}" for j in range(20)),
            ok=True,
            priority=100 - i,
        )
        for i in range(6)
    ]
    result = KnowledgeFetchResult(root_url="https://example.test/", pages=pages)
    chunks = result.chunks(target_items_per_chunk=15, max_chunks=3)
    assert len(chunks) <= 3
    assert sum(count_price_signals(chunk) for chunk in chunks) == 6 * 20
    for i in range(6):
        assert any(f"https://example.test/p{i}" in chunk for chunk in chunks)


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1/secret",
        "http://localhost/secret",
        "http://169.254.169.254/latest/meta-data/",
        "http://[::1]/secret",
        "http://10.0.0.5/",
        "http://172.16.1.1/",
        "http://192.168.1.10/",
    ],
)
def test_normalize_and_safe_host_reject_private_targets(url: str) -> None:
    # Single-label names like localhost are rejected at normalize time.
    # IP literals normalize but must fail the host safety check.
    normalized = _normalize_url(url)
    if "localhost" in url:
        assert normalized is None
        return
    assert normalized is not None
    host = httpx.URL(normalized).host
    assert host is not None
    assert _is_safe_host(host) is False


def test_fetch_blocks_redirect_to_loopback() -> None:
    root = "https://example-salon.test/"
    fetched_hosts: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        fetched_hosts.append(request.url.host or "")
        url = str(request.url)
        if url.endswith("/robots.txt") or "sitemap" in url:
            return httpx.Response(404, request=request, text="missing")
        if request.method == "HEAD":
            return httpx.Response(404, request=request)
        if request.url.host == "example-salon.test":
            return httpx.Response(
                302,
                request=request,
                headers={"location": "http://127.0.0.1/internal"},
            )
        return httpx.Response(200, request=request, text="should-not-fetch")

    transport = httpx.MockTransport(handler)
    with _patch_client(transport):
        discovery = discover_salon_knowledge(root)
        result = fetch_salon_knowledge(root)

    assert "127.0.0.1" not in fetched_hosts
    assert all("127.0.0.1" not in page.url for page in discovery.candidate_pages)
    assert result is None or not result.has_content


def test_sitemap_index_does_not_fetch_off_host_private_child() -> None:
    from app.db.website_crawler import _make_http_client

    root = "https://example-salon.test/"
    index_xml = """<?xml version="1.0"?>
    <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <sitemap><loc>http://127.0.0.1/evil-sitemap.xml</loc></sitemap>
      <sitemap><loc>https://evil.example/sitemap.xml</loc></sitemap>
    </sitemapindex>
    """
    fetched: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        fetched.append(str(request.url))
        url = str(request.url)
        if url.endswith("/robots.txt"):
            return httpx.Response(404, request=request, text="missing")
        if url.endswith("/sitemap.xml"):
            return _xml_response(url, index_xml)
        if url.endswith("/sitemap_index.xml"):
            return httpx.Response(404, request=request, text="missing")
        if request.method == "HEAD":
            return httpx.Response(404, request=request)
        if "evil" in url or "127.0.0.1" in url:
            return httpx.Response(200, request=request, text="<urlset></urlset>")
        return _html_response(url, "<html><body><p>Home</p></body></html>")

    transport = httpx.MockTransport(handler)
    with _patch_client(transport):
        with _make_http_client() as client:
            found = _parse_sitemap_candidates(client, root)

    assert found == []
    assert not any("127.0.0.1" in url for url in fetched)
    assert not any("evil.example" in url for url in fetched)


def test_discover_rejects_private_literal_root() -> None:
    discovery = discover_salon_knowledge("http://127.0.0.1/")
    assert discovery.candidate_pages == []
    assert any("unable to read website" in w.lower() for w in discovery.warnings)
    assert fetch_salon_knowledge("http://169.254.169.254/latest/meta-data/") is None


def test_html_keeps_footer_and_json_ld_contact() -> None:
    from app.db.website_crawler import _html_to_text_and_contact

    html = """
    <html>
      <head>
        <script type="application/ld+json">
        {
          "@type": "HairSalon",
          "name": "Studio Lauren",
          "telephone": "(555) 123-4567",
          "address": {
            "@type": "PostalAddress",
            "streetAddress": "123 Main St",
            "addressLocality": "Austin",
            "addressRegion": "TX",
            "postalCode": "78701"
          }
        }
        </script>
      </head>
      <body>
        <nav>Home Services</nav>
        <main><h1>Menu</h1><p>Women's Haircut $40</p><p>Blow dry $30</p></main>
        <footer>Visit us at 456 Side Ave, Austin, TX 78702 · (555) 999-0000</footer>
      </body>
    </html>
    """
    text, contact = _html_to_text_and_contact(html)
    # Body stays menu-focused; contact is returned separately for one-shot merge injection.
    assert "Women's Haircut $40" in text
    assert "Blow dry $30" in text
    assert "STRUCTURED_CONTACT" not in text
    assert "FOOTER" not in text
    assert "456 Side Ave" not in text
    assert contact.business_name == "Studio Lauren"
    assert contact.phone == "(555) 123-4567"
    assert contact.address is not None
    assert "123 Main St" in contact.address
    assert "Austin" in contact.address


def test_page_body_budget_prefers_menu_over_footer_noise() -> None:
    from app.db.website_crawler import FetchedPage, KnowledgeFetchResult, PageContact

    menu = "\n".join([f"Service {i} ${20 + i}" for i in range(80)])
    pages = [
        FetchedPage(
            url="https://example.com/services",
            page_type="services",
            text=menu,
            ok=True,
            priority=90,
        )
        for _ in range(8)
    ]
    result = KnowledgeFetchResult(
        root_url="https://example.com",
        pages=pages,
        contact=PageContact(
            business_name="Studio Lauren",
            phone="(555) 123-4567",
            address="123 Main St, Austin, TX 78701",
        ),
    )
    combined = result.combined_text
    assert "Service 0 $20" in combined
    assert combined.count("Service ") >= 40
