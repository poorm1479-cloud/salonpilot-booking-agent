"""Per-tenant lock to serialize Twilio number provisioning attempts.

# TODO: Replace with a DB advisory lock or Redis lock when running multiple
# server instances; this in-process lock only protects a single process.
"""

from __future__ import annotations

import threading
from collections.abc import Iterator
from contextlib import contextmanager

_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


def _get_lock(tenant_id: str) -> threading.Lock:
    with _locks_guard:
        if tenant_id not in _locks:
            _locks[tenant_id] = threading.Lock()
        return _locks[tenant_id]


@contextmanager
def tenant_provisioning_lock(tenant_id: str) -> Iterator[None]:
    lock = _get_lock(tenant_id)
    lock.acquire()
    try:
        yield
    finally:
        lock.release()
