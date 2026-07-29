"""Integration tests for Supabase-backed session storage."""

from __future__ import annotations

import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed

import pytest
from postgrest.exceptions import APIError
from supabase import Client

from app.core.session_manager.context import SessionContext
from app.core.session_manager.manager import SessionManager
from app.core.session_manager.supabase_store import SupabaseSessionStore
from app.schemas.enums.stage import StageEnum
from app.schemas.state import BookingState, CustomerState, StateSnapshot
from tests.conftest import integration

pytestmark = integration


@pytest.fixture(autouse=True)
def _require_conversations_turn_index(supabase_client: Client) -> None:
    try:
        supabase_client.table("conversations").select("turn_index").limit(1).execute()
    except APIError as exc:
        if exc.code in ("PGRST204", "42703", "PGRST202"):
            pytest.skip(
                "Migration 20250802000008 not applied "
                "(conversations.turn_index / increment_conversation_turn RPC missing)"
            )
        raise
    try:
        supabase_client.rpc(
            "increment_conversation_turn",
            {
                "p_tenant_id": "00000000-0000-0000-0000-000000000000",
                "p_conversation_id": "00000000-0000-0000-0000-000000000000",
            },
        ).execute()
    except APIError as exc:
        if exc.code == "PGRST202":
            pytest.skip(
                "Migration 20250802000008 not applied "
                "(increment_conversation_turn RPC missing)"
            )
        raise
    try:
        supabase_client.rpc(
            "persist_turn",
            {
                "p_tenant_id": "00000000-0000-0000-0000-000000000000",
                "p_conversation_id": "00000000-0000-0000-0000-000000000000",
                "p_state": {},
                "p_stage": "START",
            },
        ).execute()
    except APIError as exc:
        if exc.code == "PGRST202":
            pytest.skip(
                "Migration 20250802000009 not applied (persist_turn RPC missing)"
            )
        if exc.code == "P0001" and "conversation not found" in str(exc).lower():
            return
        raise


@pytest.fixture
def session_store(supabase_client: Client) -> SupabaseSessionStore:
    return SupabaseSessionStore(supabase_client)


@pytest.fixture
def conversation_tenant(supabase_client: Client):
    suffix = uuid.uuid4().hex[:12]
    tenant_resp = (
        supabase_client.table("tenants")
        .insert(
            {
                "name": f"pytest-session-tenant-{suffix}",
                "timezone": "America/Los_Angeles",
            }
        )
        .execute()
    )
    tenant_id = str(tenant_resp.data[0]["id"])
    try:
        yield tenant_id
    finally:
        conv_rows = (
            supabase_client.table("conversations")
            .select("id")
            .eq("tenant_id", tenant_id)
            .execute()
        ).data or []
        conv_ids = [str(row["id"]) for row in conv_rows]
        if conv_ids:
            supabase_client.table("messages").delete().in_(
                "conversation_id", conv_ids
            ).execute()
        supabase_client.table("conversations").delete().eq("tenant_id", tenant_id).execute()
        supabase_client.table("tenants").delete().eq("id", tenant_id).execute()


def _rich_state() -> StateSnapshot:
    return StateSnapshot(
        stage=StageEnum.OFFERING_SLOTS,
        booking=BookingState(
            service="Haircut",
            date="2026-08-15",
            time="14:30",
            staff="Alex",
        ),
        customer=CustomerState(
            id="cust-1",
            name="Sam",
            phone="+15551234567",
            phone_confirmed=True,
        ),
        offered_slots=["slot-a", "slot-b"],
        selected_slot_id="slot-a",
    )


def test_create_get_round_trip_preserves_enums(
    session_store: SupabaseSessionStore,
    conversation_tenant: str,
) -> None:
    session_id = str(uuid.uuid4())
    initial = SessionContext(
        session_id=session_id,
        tenant_id=conversation_tenant,
        turn_index=0,
        state=_rich_state(),
    )
    created = session_store.create(initial)
    loaded = session_store.get(session_id)

    assert loaded is not None
    assert loaded.session_id == session_id
    assert loaded.tenant_id == conversation_tenant
    assert loaded.turn_index == 0
    assert loaded.state.stage == StageEnum.OFFERING_SLOTS
    assert loaded.state.booking.service == "Haircut"
    assert loaded.state.customer.phone_confirmed is True
    assert loaded.state.offered_slots == ["slot-a", "slot-b"]
    assert loaded.state.selected_slot_id == "slot-a"
    assert created.state.model_dump(mode="json") == loaded.state.model_dump(mode="json")


def test_update_persists_and_get_reflects_changes(
    session_store: SupabaseSessionStore,
    conversation_tenant: str,
) -> None:
    session_id = str(uuid.uuid4())
    context = SessionContext(
        session_id=session_id,
        tenant_id=conversation_tenant,
        turn_index=2,
        state=StateSnapshot(
            stage=StageEnum.START,
            booking=BookingState(),
            customer=CustomerState(),
            offered_slots=[],
        ),
    )
    session_store.create(context)
    new_state = _rich_state().model_copy(update={"stage": StageEnum.CONFIRMING})
    updated = session_store.update(
        context.model_copy(update={"state": new_state, "turn_index": 2}),
    )
    reloaded = session_store.get(session_id)

    assert updated.state.stage == StageEnum.CONFIRMING
    assert reloaded is not None
    assert reloaded.state.stage == StageEnum.CONFIRMING
    assert reloaded.state.booking.date == "2026-08-15"


def test_increment_turn_sequential_under_concurrency(
    session_store: SupabaseSessionStore,
    conversation_tenant: str,
) -> None:
    session_id = str(uuid.uuid4())
    session_store.create(
        SessionContext(
            session_id=session_id,
            tenant_id=conversation_tenant,
            turn_index=0,
            state=StateSnapshot(
                stage=StageEnum.START,
                booking=BookingState(),
                customer=CustomerState(),
                offered_slots=[],
            ),
        ),
    )
    workers = 8
    # Production path: one store, thread-local httpx client per worker thread.
    prod_store = SupabaseSessionStore()

    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [
            pool.submit(prod_store.increment_turn, conversation_tenant, session_id)
            for _ in range(workers)
        ]
        results = [future.result() for future in as_completed(futures)]

    final = session_store.get(session_id)
    assert final is not None
    assert final.turn_index == workers
    assert len({r.turn_index for r in results}) == workers


def test_get_missing_returns_none(
    session_store: SupabaseSessionStore,
) -> None:
    assert session_store.get(str(uuid.uuid4())) is None


def test_session_manager_with_supabase_store_increment(
    supabase_client: Client,
    conversation_tenant: str,
) -> None:
    manager = SessionManager(store=SupabaseSessionStore(supabase_client))
    context = manager.create_session(tenant_id=conversation_tenant)
    after = manager.increment_turn(context.session_id)
    assert after.turn_index == 1


def test_persist_turn_updates_state_stage_and_increments_turn_index(
    session_store: SupabaseSessionStore,
    conversation_tenant: str,
) -> None:
    session_id = str(uuid.uuid4())
    session_store.create(
        SessionContext(
            session_id=session_id,
            tenant_id=conversation_tenant,
            turn_index=3,
            state=StateSnapshot(
                stage=StageEnum.START,
                booking=BookingState(),
                customer=CustomerState(),
                offered_slots=[],
            ),
        ),
    )
    new_state = _rich_state().model_copy(update={"stage": StageEnum.CONFIRMING})
    result = session_store.persist_turn(conversation_tenant, session_id, new_state)
    reloaded = session_store.get(session_id)

    assert result.turn_index == 4
    assert result.state.stage == StageEnum.CONFIRMING
    assert reloaded is not None
    assert reloaded.turn_index == 4
    assert reloaded.state.stage == StageEnum.CONFIRMING
    assert reloaded.state.booking.service == "Haircut"


def test_persist_turn_wrong_tenant_raises(
    session_store: SupabaseSessionStore,
    conversation_tenant: str,
) -> None:
    session_id = str(uuid.uuid4())
    session_store.create(
        SessionContext(
            session_id=session_id,
            tenant_id=conversation_tenant,
            turn_index=0,
            state=StateSnapshot(
                stage=StageEnum.START,
                booking=BookingState(),
                customer=CustomerState(),
                offered_slots=[],
            ),
        ),
    )
    wrong_tenant = str(uuid.uuid4())
    new_state = StateSnapshot(
        stage=StageEnum.COLLECTING_SERVICE,
        booking=BookingState(),
        customer=CustomerState(),
        offered_slots=[],
    )
    with pytest.raises(ValueError, match="Session not found"):
        session_store.persist_turn(wrong_tenant, session_id, new_state)
