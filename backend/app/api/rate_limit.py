from __future__ import annotations

import os
import time
from collections import defaultdict, deque
from threading import Lock

from fastapi import Depends, HTTPException, Request, status

from app.auth.dependencies import get_optional_auth_user_id


class IPRateLimiter:
    """Simple sliding-window rate limiter keyed by an opaque client key."""

    def __init__(self, max_requests: int = 20, window_seconds: int = 60) -> None:
        self._max_requests = max_requests
        self._window_seconds = window_seconds
        self._events: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def reset(self) -> None:
        with self._lock:
            self._events.clear()

    def check(self, client_ip: str) -> None:
        now = time.monotonic()
        cutoff = now - self._window_seconds

        with self._lock:
            events = self._events[client_ip]
            while events and events[0] <= cutoff:
                events.popleft()

            if len(events) >= self._max_requests:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Rate limit exceeded. Try again in a minute.",
                )

            events.append(now)


def _trusted_proxy_count() -> int:
    raw = (os.getenv("TRUSTED_PROXY_COUNT") or "0").strip()
    try:
        value = int(raw)
    except ValueError:
        return 0
    return max(0, value)


def get_client_ip(request: Request) -> str:
    """Resolve client IP, trusting X-Forwarded-For only when configured.

    TRUSTED_PROXY_COUNT=0 (default): ignore X-Forwarded-For and use the
    direct TCP peer (`request.client.host`). When N > 0, take the entry
    N positions from the right of the X-Forwarded-For list (the client as
    seen by the outermost trusted proxy).
    """
    peer = request.client.host if request.client and request.client.host else "unknown"
    trusted = _trusted_proxy_count()
    if trusted <= 0:
        return peer

    forwarded = request.headers.get("x-forwarded-for")
    if not forwarded:
        return peer

    parts = [part.strip() for part in forwarded.split(",") if part.strip()]
    if not parts:
        return peer

    # Rightmost entry is appended by the nearest proxy (client as it observed it).
    # TRUSTED_PROXY_COUNT=N selects the Nth entry from the right.
    index = len(parts) - trusted
    if index < 0:
        # Fewer hops than claimed trusted proxies — fall back to leftmost.
        return parts[0]
    return parts[index]


# Anonymous (IP) limits
_serpapi_search_limiter = IPRateLimiter(max_requests=20, window_seconds=60)
# Enrichment is expensive (crawl + LLM); keep anonymous traffic very low.
_enrichment_limiter = IPRateLimiter(max_requests=5, window_seconds=3600)
_public_book_read_limiter = IPRateLimiter(max_requests=60, window_seconds=60)
_public_book_create_limiter = IPRateLimiter(max_requests=10, window_seconds=60)
_public_book_chat_limiter = IPRateLimiter(max_requests=20, window_seconds=60)

# Authenticated (user-id) limits — more generous than anonymous
_serpapi_user_limiter = IPRateLimiter(max_requests=40, window_seconds=60)
_enrichment_user_limiter = IPRateLimiter(max_requests=10, window_seconds=60)


def check_serpapi_search_rate_limit(
    request: Request,
    auth_user_id: str | None = Depends(get_optional_auth_user_id),
) -> None:
    if auth_user_id:
        _serpapi_user_limiter.check(f"user:{auth_user_id}")
    else:
        _serpapi_search_limiter.check(get_client_ip(request))


def check_enrichment_rate_limit(
    request: Request,
    auth_user_id: str | None = Depends(get_optional_auth_user_id),
) -> None:
    if auth_user_id:
        _enrichment_user_limiter.check(f"user:{auth_user_id}")
    else:
        _enrichment_limiter.check(get_client_ip(request))


def reset_serpapi_search_rate_limiter() -> None:
    """Reset rate limiter state (for tests)."""
    _serpapi_search_limiter.reset()
    _serpapi_user_limiter.reset()


def reset_enrichment_rate_limiter() -> None:
    """Reset enrichment rate limiter state (for tests)."""
    _enrichment_limiter.reset()
    _enrichment_user_limiter.reset()


def check_public_book_read_rate_limit(request: Request) -> None:
    _public_book_read_limiter.check(get_client_ip(request))


def check_public_book_create_rate_limit(request: Request) -> None:
    _public_book_create_limiter.check(get_client_ip(request))


def check_public_book_chat_rate_limit(request: Request) -> None:
    _public_book_chat_limiter.check(get_client_ip(request))


def reset_public_book_rate_limiters() -> None:
    """Reset public book rate limiter state (for tests)."""
    _public_book_read_limiter.reset()
    _public_book_create_limiter.reset()
    _public_book_chat_limiter.reset()
