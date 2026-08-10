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


def test_negative_prices_coerced_to_none(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level("WARNING"):
        item = ServiceCatalogItem.model_validate(
            {
                "name": "Odd Cut",
                "price_min": -10,
                "price_max": -5,
            }
        )
    assert item.price_min is None
    assert item.price_max is None
    assert any("price_min" in record.message for record in caplog.records)
    assert any("price_max" in record.message for record in caplog.records)


def test_inverted_price_range_nulled(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level("WARNING"):
        item = ServiceCatalogItem.model_validate(
            {
                "name": "Balayage",
                "price_min": 65,
                "price_max": 45,
            }
        )
    assert item.price_min is None
    assert item.price_max is None
    assert any("inverted" in record.message for record in caplog.records)


def test_name_truncated_to_200(caplog: pytest.LogCaptureFixture) -> None:
    long_name = "A" * 250
    with caplog.at_level("WARNING"):
        item = ServiceCatalogItem.model_validate({"name": long_name})
    assert len(item.name) == 200
    assert item.name == "A" * 200
    assert any("truncated" in record.message for record in caplog.records)


def test_blank_name_allowed_with_warning(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level("WARNING"):
        item = ServiceCatalogItem.model_validate({"name": "   "})
    assert item.name == ""
    assert any("empty string" in record.message for record in caplog.records)


def test_duration_min_out_of_range_coerced_to_none(
    caplog: pytest.LogCaptureFixture,
) -> None:
    with caplog.at_level("WARNING"):
        too_low = ServiceCatalogItem.model_validate(
            {"name": "Flash", "duration_min": 0}
        )
        too_high = ServiceCatalogItem.model_validate(
            {"name": "Marathon", "duration_min": 1441}
        )
    assert too_low.duration_min is None
    assert too_high.duration_min is None
    assert any("duration_min" in record.message for record in caplog.records)


def test_included_items_truncated_to_50(caplog: pytest.LogCaptureFixture) -> None:
    items = [f"item-{i}" for i in range(60)]
    with caplog.at_level("WARNING"):
        item = ServiceCatalogItem.model_validate(
            {"name": "Package", "included_items": items}
        )
    assert item.included_items is not None
    assert len(item.included_items) == 50
    assert any("included_items length" in record.message for record in caplog.records)


def test_category_and_source_page_truncated(
    caplog: pytest.LogCaptureFixture,
) -> None:
    with caplog.at_level("WARNING"):
        item = ServiceCatalogItem.model_validate(
            {
                "name": "Cut",
                "category": "C" * 150,
                "source_page": "https://example.com/" + ("p" * 500),
            }
        )
    assert len(item.category) == 100
    assert item.source_page is not None
    assert len(item.source_page) == 500


def test_coerced_catalog_item_maps_to_service_create() -> None:
    """Path via service_catalog_item_to_service_create after draft coercion."""
    from app.schemas.services import service_catalog_item_to_service_create

    item = ServiceCatalogItem.model_validate(
        {
            "name": "  Cut  ",
            "price_min": -20,
            "price_max": 40,
            "duration_min": 45,
            "category": "Hair",
        }
    )
    created = service_catalog_item_to_service_create(item)
    assert created.name == "Cut"
    assert created.price_min is None
    assert created.price_max == 40
    assert created.duration_minutes == 45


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
        business_name="Studio Lauren",
        phone="(555) 123-4567",
        address="123 Main St, Austin, TX",
        business_hours={"Monday": "9:00 AM - 5:00 PM", "Sunday": "Closed"},
        extraction_confidence="medium",
        provider_used="openai",
    )
    profile = catalog_to_salon_profile(catalog)
    assert [service.name for service in profile.services] == [
        "Haircut",
        "Color Refresh Package",
    ]
    assert profile.amenities == ["Complimentary coffee"]
    assert profile.business_name == "Studio Lauren"
    assert profile.phone == "(555) 123-4567"
    assert profile.address == "123 Main St, Austin, TX"
    assert profile.business_hours == {
        "Monday": "9:00 AM - 5:00 PM",
        "Sunday": "Closed",
    }
    package = next(
        service for service in profile.services if service.service_type == "package"
    )
    assert package.included_items == ["Roots touch up", "Haircut", "Blow dry"]


def test_service_catalog_drops_null_business_hours_days() -> None:
    catalog = ServiceCatalog.model_validate(
        {
            "items": [{"name": "Cut", "price_min": 40, "price_max": 40}],
            "business_hours": {
                "Monday": "9:00 AM - 5:00 PM",
                "Tuesday": None,
                "Wednesday": "null",
                "Thursday": "",
                "Friday": "10:00 AM - 4:00 PM",
            },
        }
    )
    assert catalog.business_hours == {
        "Monday": "9:00 AM - 5:00 PM",
        "Friday": "10:00 AM - 4:00 PM",
    }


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
