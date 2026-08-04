from __future__ import annotations

import time
from collections import defaultdict, deque
from threading import Lock

from fastapi import HTTPException, Request, status


class IPRateLimiter:
    """Simple sliding-window rate limiter keyed by client IP."""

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


def get_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


_serpapi_search_limiter = IPRateLimiter(max_requests=20, window_seconds=60)


def check_serpapi_search_rate_limit(request: Request) -> None:
    _serpapi_search_limiter.check(get_client_ip(request))


def reset_serpapi_search_rate_limiter() -> None:
    """Reset rate limiter state (for tests)."""
    _serpapi_search_limiter.reset()
