/**
 * Mirrors backend/app/schemas/onboarding.py
 */

import type { PriceUnit, ServiceType } from "./services";

export type SalonService = {
  name: string;
  price_min: number | null;
  price_max: number | null;
  duration_min: number | null;
  category: string | null;
  service_type: ServiceType;
  requires_consultation: boolean;
  price_unit: PriceUnit | null;
  included_items: string[] | null;
};

/** UI-friendly summary derived from SKAE ServiceCatalog (+ optional extras). */
export type SalonProfile = {
  business_name: string | null;
  phone: string | null;
  address: string | null;
  description: string | null;
  services: SalonService[];
  amenities: string[];
  specialties: string[];
  business_hours: Record<string, string> | null;
  social_links: Record<string, string> | null;
  confidence: "high" | "medium" | "low";
  provider_used: "groq" | "openai" | null;
};

export type ServiceCatalogItem = {
  category: string;
  name: string;
  price_min: number | null;
  price_max: number | null;
  price_unit: PriceUnit | null;
  duration_min: number | null;
  source_page: string | null;
  service_type: ServiceType;
  requires_consultation: boolean;
  included_items: string[] | null;
};

export type ServiceCatalog = {
  items: ServiceCatalogItem[];
  business_name: string | null;
  phone: string | null;
  address: string | null;
  business_hours: Record<string, string> | null;
  description: string | null;
  extraction_confidence: "high" | "medium" | "low";
  pages_used: string[];
  warnings: string[];
  provider_used: "groq" | "openai" | null;
};

export type PlacesDetailsPayload = {
  place_id: string;
  name: string;
  formatted_address: string;
  lat: number;
  lng: number;
  website: string | null;
  phone: string | null;
  weekday_text: string[] | null;
};

export type OnboardingEnrichmentResult = {
  places_details: PlacesDetailsPayload | null;
  service_catalog: ServiceCatalog | null;
  salon_profile: SalonProfile | null;
  website_url: string | null;
  sources_used: string[];
  warnings: string[];
};

export type EnrichStage =
  | "places"
  | "discovery"
  | "fetch"
  | "merge"
  | "ai_extract"
  | "done";

export type StageStatus =
  | "started"
  | "done"
  | "done_with_warnings"
  | "skipped"
  | "failed";

export type EnrichStageEvent = {
  type: "stage";
  stage: EnrichStage;
  status: StageStatus;
  message: string;
  detail: string | null;
  current: number | null;
  total: number | null;
};

export type EnrichFetchPageEvent = {
  type: "fetch_page";
  url: string;
  index: number;
  total: number;
  status: "fetching" | "ok" | "failed";
  message: string | null;
};

export type EnrichResultEvent = {
  type: "result";
  data: OnboardingEnrichmentResult;
};

export type EnrichErrorEvent = {
  type: "error";
  message: string;
  recoverable: boolean;
};

export type EnrichProgressEvent =
  | EnrichStageEvent
  | EnrichFetchPageEvent
  | EnrichResultEvent
  | EnrichErrorEvent;

/** mirrors app/db/serpapi_client.PlaceSearchResult */
export type PlaceSearchResult = {
  name: string;
  formatted_address: string;
  lat: number;
  lng: number;
  google_place_id?: string | null;
  website?: string | null;
};

export type EnrichOnboardingRequest = {
  place_id?: string | null;
  serp_result: PlaceSearchResult;
};
