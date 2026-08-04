"""Unit tests for session find-or-create and Twilio helpers."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException

from app.auth.twilio_signature import verify_twilio_signature
from app.core.session_manager.manager import SessionManager
from app.core.session_manager.memory_store import MemorySessionStore
from app.db.tenant_repository import TenantRepository


def test_find_active_session_returns_recent_match() -> None:
    store = MemorySessionStore()
    manager = SessionManager(store=store)
    tenant_id = str(uuid.uuid4())
    external_id = "+15551234567"

    created = manager.create_session(
        tenant_id,
        channel="sms",
        external_id=external_id,
    )
    found = manager.find_active_session(tenant_id, "sms", external_id)
    assert found is not None
    assert found.session_id == created.session_id


def test_find_active_session_returns_none_when_ended() -> None:
    store = MemorySessionStore()
    manager = SessionManager(store=store)
    tenant_id = str(uuid.uuid4())
    external_id = "+15559876543"

    created = manager.create_session(
        tenant_id,
        channel="sms",
        external_id=external_id,
    )
    store._meta[created.session_id]["ended_at"] = datetime.now(timezone.utc)

    assert manager.find_active_session(tenant_id, "sms", external_id) is None


def test_find_or_create_session_reuses_active_session() -> None:
    store = MemorySessionStore()
    manager = SessionManager(store=store)
    tenant_id = str(uuid.uuid4())
    external_id = "+15551112222"

    first = manager.create_session(tenant_id, channel="sms", external_id=external_id)
    second = manager.find_or_create_session(tenant_id, "sms", external_id)

    assert second.session_id == first.session_id


def test_create_session_defaults_to_web_debug_channel() -> None:
    store = MemorySessionStore()
    manager = SessionManager(store=store)
    tenant_id = str(uuid.uuid4())

    context = manager.create_session(tenant_id)
    meta = store._meta[context.session_id]

    assert meta["channel"] == "web_debug"
    assert meta["external_id"] is None


@pytest.mark.asyncio
async def test_verify_twilio_signature_rejects_invalid_signature() -> None:
    request = MagicMock()
    request.headers = {"X-Twilio-Signature": "bad-signature"}
    request.url.scheme = "https"
    request.url.netloc = "example.com"
    request.url.path = "/twilio/sms"
    request.url.query = ""
    request.form = AsyncMock(
        return_value={"From": "+15550001111", "To": "+15550002222", "Body": "hi"},
    )

    with patch.dict("os.environ", {"TWILIO_AUTH_TOKEN": "test-token"}):
        with patch(
            "app.auth.twilio_signature.RequestValidator.validate",
            return_value=False,
        ):
            with pytest.raises(HTTPException) as exc_info:
                await verify_twilio_signature(request)

    assert exc_info.value.status_code == 403


def test_find_tenant_by_phone_number_returns_tenant_id() -> None:
    client = MagicMock()
    client.table.return_value.select.return_value.eq.return_value.limit.return_value.execute.return_value = MagicMock(
        data=[{"id": "tenant-123"}],
    )
    repo = TenantRepository(client=client)

    assert repo.find_tenant_by_phone_number("+15550009999") == "tenant-123"

    client.table.assert_called_with("tenants")
    client.table.return_value.select.assert_called_with("id")
    client.table.return_value.select.return_value.eq.assert_called_with(
        "twilio_phone_number",
        "+15550009999",
    )
