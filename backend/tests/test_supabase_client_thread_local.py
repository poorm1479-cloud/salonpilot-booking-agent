"""Thread-local Supabase client resolution (no live Supabase required)."""

from __future__ import annotations

import threading

from app.db import supabase_client as supabase_client_module


def test_get_supabase_client_returns_one_instance_per_thread(monkeypatch) -> None:
    counter = {"n": 0}
    lock = threading.Lock()
    worker_count = 4
    barrier = threading.Barrier(worker_count)

    def fake_create() -> tuple[int]:
        with lock:
            counter["n"] += 1
            return (counter["n"],)

    # Isolate from any prior thread-local state in this process.
    monkeypatch.setattr(supabase_client_module, "_thread_local", threading.local())
    monkeypatch.setattr(supabase_client_module, "create_supabase_client", fake_create)

    # Key by worker id — do not use threading.get_ident(). On Linux CI, tids can be
    # reused when short-lived threads finish before the next is scheduled, which
    # collapses results into a single dict entry.
    per_worker: dict[int, tuple[int]] = {}
    errors: list[BaseException] = []

    def in_thread(worker_id: int) -> None:
        try:
            barrier.wait(timeout=5)
            first = supabase_client_module.get_supabase_client()
            second = supabase_client_module.get_supabase_client()
            assert first is second
            with lock:
                per_worker[worker_id] = first
        except BaseException as exc:  # noqa: BLE001 - surface worker failures in parent
            with lock:
                errors.append(exc)

    workers = [
        threading.Thread(target=in_thread, args=(worker_id,))
        for worker_id in range(worker_count)
    ]
    for worker in workers:
        worker.start()
    for worker in workers:
        worker.join()

    assert errors == []
    assert len(per_worker) == worker_count
    assert len({token[0] for token in per_worker.values()}) == worker_count
    assert counter["n"] == worker_count
