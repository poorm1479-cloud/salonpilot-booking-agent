"""Tests for services bulk confirm-save and onboarding gate helpers."""

from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.auth.dependencies import get_current_auth_user_id
from app.dependencies import get_tenant_repository
from app.main import app
from app.schemas.onboarding import ServiceCatalogItem
from app.schemas.services import (
    ServiceCreate,
    service_catalog_item_to_service_create,
)
from tests.auth_helpers import make_es256_access_token

client = TestClient(app)


class _FakeTenantRepository:
    def __init__(self) -> None:
        self.members: set[tuple[str, str]] = {("user-abc", "tenant-1")}
        self.onboarding_complete: set[str] = set()
        self.services: dict[str, list[dict]] = {"tenant-1": []}
        self.amenities: dict[str, list[str]] = {"tenant-1": []}
        self.business_hours: dict[str, dict] = {}
        self.replace_calls: list[dict] = []
        self.hours_calls: list[dict] = []

    def is_tenant_member(self, auth_user_id: str, tenant_id: str) -> bool:
        return (auth_user_id, tenant_id) in self.members

    def is_onboarding_complete(self, tenant_id: str) -> bool:
        return tenant_id in self.onboarding_complete

    def list_services(self, tenant_id: str) -> list[dict]:
        return list(self.services.get(tenant_id, []))

    def get_amenities(self, tenant_id: str) -> list[str]:
        return list(self.amenities.get(tenant_id, []))

    def replace_services_bulk(
        self,
        tenant_id: str,
        services: list[dict],
        amenities: list[str] | None = None,
    ) -> dict:
        self.replace_calls.append(
            {
                "tenant_id": tenant_id,
                "services": services,
                "amenities": amenities or [],
            }
        )
        if tenant_id not in self.services and tenant_id != "tenant-1":
            # unknown tenants used for 403 tests never reach here
            pass
        rows: list[dict] = []
        for item in services:
            rows.append(
                {
                    "id": str(uuid4()),
                    "tenant_id": tenant_id,
                    "name": item["name"],
                    "duration_minutes": item["duration_minutes"],
                    "price": item.get("price"),
                    "price_min": item.get("price_min"),
                    "price_max": item.get("price_max"),
                    "price_unit": item.get("price_unit"),
                    "category": item.get("category", "General"),
                    "service_type": item.get("service_type", "core"),
                    "requires_consultation": item.get("requires_consultation", False),
                    "included_items": item.get("included_items"),
                    "source": item.get("source", "manual"),
                    "is_active": item.get("is_active", True),
                    "created_at": datetime.now(timezone.utc).isoformat(),
                }
            )
        self.services[tenant_id] = rows
        self.amenities[tenant_id] = list(amenities or [])
        completed = None
        if tenant_id in self.business_hours and rows:
            completed = datetime.now(timezone.utc).isoformat()
            self.onboarding_complete.add(tenant_id)
        return {
            "tenant_id": tenant_id,
            "service_count": len(rows),
            "onboarding_completed_at": completed,
        }

    def update_business_hours(self, tenant_id: str, business_hours: dict) -> dict:
        self.hours_calls.append(
            {"tenant_id": tenant_id, "business_hours": business_hours}
        )
        self.business_hours[tenant_id] = business_hours
        completed = None
        if self.services.get(tenant_id) and business_hours:
            completed = datetime.now(timezone.utc).isoformat()
            self.onboarding_complete.add(tenant_id)
        return {
            "tenant_id": tenant_id,
            "onboarding_completed_at": completed,
        }


@pytest.fixture
def fake_repo() -> _FakeTenantRepository:
    repo = _FakeTenantRepository()

    def _user() -> str:
        return "user-abc"

    app.dependency_overrides[get_current_auth_user_id] = _user
    app.dependency_overrides[get_tenant_repository] = lambda: repo
    yield repo
    app.dependency_overrides.clear()


def _auth_headers() -> dict[str, str]:
    token = make_es256_access_token(sub="user-abc")
    return {"Authorization": f"Bearer {token}"}


def test_bulk_rejects_missing_duration_minutes(fake_repo: _FakeTenantRepository) -> None:
    response = client.post(
        "/tenants/tenant-1/services/bulk",
        headers=_auth_headers(),
        json={
            "services": [
                {"name": "Cut", "duration_minutes": 45},
                {"name": "Color"},  # missing duration_minutes
            ],
            "amenities": [],
        },
    )
    assert response.status_code == 422
    assert fake_repo.replace_calls == []


def test_bulk_replaces_existing_services(fake_repo: _FakeTenantRepository) -> None:
    fake_repo.services["tenant-1"] = [
        {
            "id": str(uuid4()),
            "tenant_id": "tenant-1",
            "name": "Old",
            "duration_minutes": 30,
            "category": "Hair",
            "service_type": "core",
            "requires_consultation": False,
            "source": "manual",
            "is_active": True,
        }
    ]

    response = client.post(
        "/tenants/tenant-1/services/bulk",
        headers=_auth_headers(),
        json={
            "services": [
                {
                    "name": "Cut",
                    "duration_minutes": 45,
                    "price_min": 40,
                    "source": "ai_extracted",
                },
                {
                    "name": "Color",
                    "duration_minutes": 90,
                    "price_min": 120,
                    "source": "edited",
                },
            ],
            "amenities": ["Wifi"],
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert [item["name"] for item in body["services"]] == ["Cut", "Color"]
    assert body["amenities"] == ["Wifi"]
    assert len(fake_repo.replace_calls) == 1
    assert len(fake_repo.services["tenant-1"]) == 2
    assert all(row["name"] != "Old" for row in fake_repo.services["tenant-1"])


def test_bulk_sets_onboarding_when_hours_exist(fake_repo: _FakeTenantRepository) -> None:
    fake_repo.business_hours["tenant-1"] = {
        "mon": {"open": "09:00", "close": "17:00"}
    }

    response = client.post(
        "/tenants/tenant-1/services/bulk",
        headers=_auth_headers(),
        json={
            "services": [{"name": "Cut", "duration_minutes": 45}],
            "amenities": [],
        },
    )
    assert response.status_code == 200
    assert response.json()["onboarding_completed_at"] is not None
    assert "tenant-1" in fake_repo.onboarding_complete


def test_bulk_leaves_onboarding_null_without_hours(
    fake_repo: _FakeTenantRepository,
) -> None:
    response = client.post(
        "/tenants/tenant-1/services/bulk",
        headers=_auth_headers(),
        json={
            "services": [{"name": "Cut", "duration_minutes": 45}],
            "amenities": [],
        },
    )
    assert response.status_code == 200
    assert response.json()["onboarding_completed_at"] is None
    assert "tenant-1" not in fake_repo.onboarding_complete


def test_business_hours_completes_when_services_exist(
    fake_repo: _FakeTenantRepository,
) -> None:
    fake_repo.services["tenant-1"] = [
        {
            "id": str(uuid4()),
            "tenant_id": "tenant-1",
            "name": "Cut",
            "duration_minutes": 45,
            "category": "Hair",
            "service_type": "core",
            "requires_consultation": False,
            "source": "manual",
            "is_active": True,
        }
    ]

    response = client.put(
        "/tenants/tenant-1/business-hours",
        headers=_auth_headers(),
        json={"business_hours": {"mon": {"open": "09:00", "close": "17:00"}}},
    )
    assert response.status_code == 200
    assert response.json()["onboarding_completed_at"] is not None


def test_bulk_invalidate_catalog_and_onboarding_caches(
    fake_repo: _FakeTenantRepository,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    catalog_calls: list[str] = []
    onboarding_calls: list[str] = []
    monkeypatch.setattr(
        "app.api.tenants.invalidate_tenant_catalog_cache",
        lambda tenant_id: catalog_calls.append(tenant_id),
    )
    monkeypatch.setattr(
        "app.api.tenants.invalidate_onboarding_complete_cache",
        lambda tenant_id: onboarding_calls.append(tenant_id),
    )
    fake_repo.business_hours["tenant-1"] = {
        "mon": {"open": "09:00", "close": "17:00"}
    }

    response = client.post(
        "/tenants/tenant-1/services/bulk",
        headers=_auth_headers(),
        json={
            "services": [{"name": "Cut", "duration_minutes": 45}],
            "amenities": [],
        },
    )
    assert response.status_code == 200
    assert catalog_calls == ["tenant-1"]
    assert onboarding_calls == ["tenant-1"]


def test_business_hours_invalidate_catalog_and_onboarding_caches(
    fake_repo: _FakeTenantRepository,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    catalog_calls: list[str] = []
    onboarding_calls: list[str] = []
    monkeypatch.setattr(
        "app.api.tenants.invalidate_tenant_catalog_cache",
        lambda tenant_id: catalog_calls.append(tenant_id),
    )
    monkeypatch.setattr(
        "app.api.tenants.invalidate_onboarding_complete_cache",
        lambda tenant_id: onboarding_calls.append(tenant_id),
    )
    fake_repo.services["tenant-1"] = [
        {
            "id": str(uuid4()),
            "tenant_id": "tenant-1",
            "name": "Cut",
            "duration_minutes": 45,
            "category": "Hair",
            "service_type": "core",
            "requires_consultation": False,
            "source": "manual",
            "is_active": True,
        }
    ]

    response = client.put(
        "/tenants/tenant-1/business-hours",
        headers=_auth_headers(),
        json={"business_hours": {"mon": {"open": "09:00", "close": "17:00"}}},
    )
    assert response.status_code == 200
    assert catalog_calls == ["tenant-1"]
    assert onboarding_calls == ["tenant-1"]


def test_bulk_forbidden_for_non_member(fake_repo: _FakeTenantRepository) -> None:
    response = client.post(
        "/tenants/other-tenant/services/bulk",
        headers=_auth_headers(),
        json={"services": [{"name": "Cut", "duration_minutes": 45}]},
    )
    assert response.status_code == 403


def test_adapter_requires_duration() -> None:
    item = ServiceCatalogItem(category="Hair", name="Cut", price_min=40)
    with pytest.raises(ValueError, match="duration_minutes"):
        service_catalog_item_to_service_create(item)

    created = service_catalog_item_to_service_create(item, duration_minutes=45)
    assert isinstance(created, ServiceCreate)
    assert created.duration_minutes == 45
    assert created.source.value == "ai_extracted"


def test_service_create_rejects_negative_price() -> None:
    with pytest.raises(Exception) as exc_info:
        ServiceCreate(name="Cut", duration_minutes=45, price_min=-10)
    assert "price_min" in str(exc_info.value).lower() or "greater" in str(
        exc_info.value
    ).lower()


def test_service_create_rejects_inverted_price_range() -> None:
    with pytest.raises(Exception, match="price_min must not exceed price_max"):
        ServiceCreate(
            name="Cut",
            duration_minutes=45,
            price_min=65,
            price_max=45,
        )


def test_service_create_rejects_overlong_name() -> None:
    with pytest.raises(Exception):
        ServiceCreate(name="A" * 201, duration_minutes=45)


def test_service_create_rejects_overlong_category() -> None:
    with pytest.raises(Exception):
        ServiceCreate(name="Cut", duration_minutes=45, category="C" * 101)


def test_service_create_rejects_duration_over_1440() -> None:
    with pytest.raises(Exception):
        ServiceCreate(name="Cut", duration_minutes=1441)


def test_service_create_rejects_overlong_included_item() -> None:
    with pytest.raises(Exception, match="included_items"):
        ServiceCreate(
            name="Package",
            duration_minutes=90,
            included_items=["x" * 201],
        )


def test_bulk_rejects_negative_price(fake_repo: _FakeTenantRepository) -> None:
    response = client.post(
        "/tenants/tenant-1/services/bulk",
        headers=_auth_headers(),
        json={
            "services": [
                {
                    "name": "Cut",
                    "duration_minutes": 45,
                    "price_min": -10,
                }
            ],
            "amenities": [],
        },
    )
    assert response.status_code == 422
    assert fake_repo.replace_calls == []


def test_bulk_rejects_inverted_price_range(
    fake_repo: _FakeTenantRepository,
) -> None:
    response = client.post(
        "/tenants/tenant-1/services/bulk",
        headers=_auth_headers(),
        json={
            "services": [
                {
                    "name": "Balayage",
                    "duration_minutes": 120,
                    "price_min": 65,
                    "price_max": 45,
                }
            ],
            "amenities": [],
        },
    )
    assert response.status_code == 422
    assert fake_repo.replace_calls == []
