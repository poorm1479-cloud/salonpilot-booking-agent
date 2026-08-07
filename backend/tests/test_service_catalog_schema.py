from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.schemas.onboarding import (
    ServiceCatalog,
    ServiceCatalogItem,
    catalog_to_salon_profile,
)
from app.services.onboarding_ai_analyzer import (
    _apply_classification_warnings,
    clear_ai_cache,
    extract_service_catalog,
)


@pytest.fixture(autouse=True)
def _clear_cache(monkeypatch: pytest.MonkeyPatch) -> None:
    clear_ai_cache()
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    yield
    clear_ai_cache()


def _completion(payload: dict) -> MagicMock:
    message = MagicMock()
    message.content = __import__("json").dumps(payload)
    choice = MagicMock()
    choice.message = message
    choice.finish_reason = "stop"
    completion = MagicMock()
    completion.choices = [choice]
    return completion


def test_unknown_service_type_coerced_to_core() -> None:
    item = ServiceCatalogItem.model_validate(
        {
            "name": "Mystery Bundle",
            "service_type": "bundle",
            "category": "Hair",
        }
    )
    assert item.service_type == "core"


def test_catalog_to_salon_profile_moves_amenities_and_keeps_package_items() -> None:
    catalog = ServiceCatalog(
        items=[
            ServiceCatalogItem(
                name="Haircut",
                service_type="core",
                price_min=40,
                price_unit="fixed",
            ),
            ServiceCatalogItem(
                name="Complimentary coffee",
                service_type="amenity",
            ),
            ServiceCatalogItem(
                name="Color Refresh Package",
                service_type="package",
                price_min=300,
                price_unit="fixed",
                included_items=["Roots touch up", "Haircut", "Blow dry"],
            ),
        ],
        extraction_confidence="medium",
        provider_used="openai",
    )
    profile = catalog_to_salon_profile(catalog)
    assert [service.name for service in profile.services] == [
        "Haircut",
        "Color Refresh Package",
    ]
    assert profile.amenities == ["Complimentary coffee"]
    package = next(
        service for service in profile.services if service.service_type == "package"
    )
    assert package.included_items == ["Roots touch up", "Haircut", "Blow dry"]


def test_classification_warnings_for_addon_and_package() -> None:
    catalog = ServiceCatalog(
        items=[
            ServiceCatalogItem(
                name="Mystery Add-on",
                service_type="add_on",
                price_min=None,
                price_max=None,
                requires_consultation=False,
            ),
            ServiceCatalogItem(
                name="Empty Package",
                service_type="package",
                included_items=None,
            ),
        ]
    )
    _apply_classification_warnings(catalog)
    assert any("add_on item 'Mystery Add-on'" in warning for warning in catalog.warnings)
    assert any(
        "package item 'Empty Package'" in warning for warning in catalog.warnings
    )


@pytest.mark.asyncio
async def test_consultation_required_pricing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    payload = {
        "items": [
            {
                "category": "Color",
                "name": "Custom Color",
                "price_min": None,
                "price_max": None,
                "price_unit": "consultation_required",
                "service_type": "core",
                "requires_consultation": True,
                "included_items": None,
            }
        ],
        "description": None,
        "extraction_confidence": "medium",
        "pages_used": [],
        "warnings": [],
    }
    client = MagicMock()
    client.chat.completions.create = AsyncMock(return_value=_completion(payload))
    with patch(
        "app.services.onboarding_ai_analyzer.AsyncOpenAI",
        return_value=client,
    ):
        catalog = await extract_service_catalog(
            "Custom Color — Book a consultation for pricing"
        )

    item = catalog.items[0]
    assert item.price_unit == "consultation_required"
    assert item.price_min is None
    assert item.requires_consultation is True


@pytest.mark.asyncio
async def test_starting_at_with_consultation_flag(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    payload = {
        "items": [
            {
                "category": "Extensions",
                "name": "Hair Extensions",
                "price_min": 150,
                "price_max": None,
                "price_unit": "starting_at",
                "service_type": "core",
                "requires_consultation": True,
                "included_items": None,
            }
        ],
        "description": None,
        "extraction_confidence": "medium",
        "pages_used": [],
        "warnings": [],
    }
    client = MagicMock()
    client.chat.completions.create = AsyncMock(return_value=_completion(payload))
    with patch(
        "app.services.onboarding_ai_analyzer.AsyncOpenAI",
        return_value=client,
    ):
        catalog = await extract_service_catalog(
            "Hair Extensions — Starting at $150, final price after consultation"
        )

    item = catalog.items[0]
    assert item.price_min == 150
    assert item.requires_consultation is True
    assert item.price_unit == "starting_at"
