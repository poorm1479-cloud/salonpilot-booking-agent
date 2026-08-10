from __future__ import annotations

from app.db.website_crawler import PageContact
from app.schemas.onboarding import ServiceCatalog
from app.services.salon_knowledge_engine import _apply_crawl_contact


def test_apply_crawl_contact_fills_empty_fields() -> None:
    catalog = ServiceCatalog()
    contact = PageContact(
        business_name="Wonderland Beauty Salon",
        phone="(424) 454-4343",
        address="5480 Wilshire Boulevard, Los Angeles, CA 90036",
    )

    result = _apply_crawl_contact(catalog, contact)

    assert result.business_name == "Wonderland Beauty Salon"
    assert result.phone == "(424) 454-4343"
    assert result.address == "5480 Wilshire Boulevard, Los Angeles, CA 90036"


def test_apply_crawl_contact_prefers_more_complete_crawl_address() -> None:
    """AI often only sees the address secondhand inside one text chunk and
    may extract just the city; the deterministic crawl match is usually
    more complete and should win even though the AI field isn't empty."""
    catalog = ServiceCatalog(address="Los Angeles")
    contact = PageContact(address="5480 Wilshire Boulevard, Los Angeles, CA 90036")

    result = _apply_crawl_contact(catalog, contact)

    assert result.address == "5480 Wilshire Boulevard, Los Angeles, CA 90036"


def test_apply_crawl_contact_keeps_ai_address_when_more_complete() -> None:
    catalog = ServiceCatalog(address="5480 Wilshire Boulevard, Los Angeles, CA 90036")
    contact = PageContact(address="Los Angeles")

    result = _apply_crawl_contact(catalog, contact)

    assert result.address == "5480 Wilshire Boulevard, Los Angeles, CA 90036"


def test_apply_crawl_contact_no_contact_returns_catalog_unchanged() -> None:
    catalog = ServiceCatalog(address="Los Angeles")

    result = _apply_crawl_contact(catalog, None)

    assert result is catalog
