"""Thread-local Supabase client resolution (no live Supabase required)."""

from __future__ import annotations

import threading

from app.db import supabase_client as supabase_client_module


def test_get_supabase_client_returns_one_instance_per_thread(monkeypatch) -> None:
    counter = {"n": 0}
    lock = threading.Lock()
    alive: list[tuple[int]] = []

    def fake_create() -> tuple[int]:
        with lock:
            counter["n"] += 1
            token = (counter["n"],)
            alive.append(token)
            return token

    monkeypatch.setattr(supabase_client_module, "create_supabase_client", fake_create)

    per_thread: dict[int, tuple[int]] = {}

    def in_thread() -> None:
        tid = threading.get_ident()
        first = supabase_client_module.get_supabase_client()
        second = supabase_client_module.get_supabase_client()
        assert first is second
        per_thread[tid] = first

    workers = [threading.Thread(target=in_thread) for _ in range(4)]
    for worker in workers:
        worker.start()
    for worker in workers:
        worker.join()

    assert len(per_thread) == 4
    assert len({token[0] for token in per_thread.values()}) == 4
    assert counter["n"] == 4
