"""In-memory gather no-input retry counts with per-entry TTL."""

from __future__ import annotations

import time
from dataclasses import dataclass

# TODO: Replace with Redis or DB when running multiple server instances;
# this in-memory store does not survive restarts or share state across workers.

_DEFAULT_TTL_SECONDS = 30 * 60


@dataclass
class _GatherRetryEntry:
    count: int
    expires_at: float


class GatherRetryStore:
    def __init__(self, ttl_seconds: float = _DEFAULT_TTL_SECONDS) -> None:
        self._ttl_seconds = ttl_seconds
        self._entries: dict[str, _GatherRetryEntry] = {}

    def increment(self, call_sid: str) -> int:
        self._purge_expired()
        current = self._entries.get(call_sid)
        count = (current.count if current is not None else 0) + 1
        self._entries[call_sid] = _GatherRetryEntry(
            count=count,
            expires_at=time.monotonic() + self._ttl_seconds,
        )
        return count

    def reset(self, call_sid: str) -> None:
        self._purge_expired()
        self._entries[call_sid] = _GatherRetryEntry(
            count=0,
            expires_at=time.monotonic() + self._ttl_seconds,
        )

    def get(self, call_sid: str) -> int:
        self._purge_expired()
        entry = self._entries.get(call_sid)
        if entry is None:
            return 0
        return entry.count

    def _purge_expired(self) -> None:
        now = time.monotonic()
        expired = [
            call_sid
            for call_sid, entry in self._entries.items()
            if entry.expires_at <= now
        ]
        for call_sid in expired:
            del self._entries[call_sid]


gather_retry_store = GatherRetryStore()
