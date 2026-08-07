"""Unit tests for GatherRetryStore TTL cleanup."""

from __future__ import annotations

import time

from app.adapters.twilio.gather_retry import GatherRetryStore


def test_increment_and_reset() -> None:
    store = GatherRetryStore(ttl_seconds=60.0)
    assert store.get("CA1") == 0
    assert store.increment("CA1") == 1
    assert store.increment("CA1") == 2
    store.reset("CA1")
    assert store.get("CA1") == 0
    assert store.increment("CA1") == 1


def test_expired_entries_are_purged_on_access() -> None:
    store = GatherRetryStore(ttl_seconds=0.01)
    store.increment("CA-old")
    assert "CA-old" in store._entries
    time.sleep(0.02)
    assert store.get("CA-old") == 0
    assert "CA-old" not in store._entries


def test_increment_after_expiry_starts_from_one() -> None:
    store = GatherRetryStore(ttl_seconds=0.01)
    store.increment("CA1")
    store.increment("CA1")
    time.sleep(0.02)
    assert store.increment("CA1") == 1
