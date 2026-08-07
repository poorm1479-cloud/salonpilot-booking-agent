"""Onboarding enrichment orchestration — delegates crawl/AI to SKAE."""

from app.services.salon_knowledge_engine import enrich_salon_onboarding_stream

__all__ = ["enrich_salon_onboarding_stream"]
