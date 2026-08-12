/**
 * Mirrors backend/app/schemas/services.py
 */

export enum ServiceType {
  core = "core",
  add_on = "add_on",
  package = "package",
  amenity = "amenity",
}

export enum ServiceSource {
  ai_extracted = "ai_extracted",
  manual = "manual",
  edited = "edited",
}

export enum PriceUnit {
  fixed = "fixed",
  starting_at = "starting_at",
  range = "range",
  consultation_required = "consultation_required",
}

export type ServiceTone =
  | "accent"
  | "ink"
  | "coral"
  | "teal"
  | "amber"
  | "sky"
  | "rose"
  | "violet"
  | "mint"
  | "plum"
  | "slate"
  | "berry";

export const SERVICE_TONES: ServiceTone[] = [
  "accent",
  "ink",
  "coral",
  "teal",
  "amber",
  "sky",
  "rose",
  "violet",
  "mint",
  "plum",
  "slate",
  "berry",
];

export type ServiceCreate = {
  name: string;
  duration_minutes: number;
  category?: string;
  tone?: ServiceTone | null;
  image_url?: string | null;
  image_urls?: string[] | null;
  /** @deprecated Prefer price_min / price_max. Dual-written for legacy RPC compat. */
  price?: number | null;
  price_min?: number | null;
  price_max?: number | null;
  price_unit?: PriceUnit | null;
  service_type?: ServiceType;
  requires_consultation?: boolean;
  included_items?: string[] | null;
  source?: ServiceSource;
  is_active?: boolean;
};

export type ServiceOut = {
  id: string;
  tenant_id: string;
  name: string;
  duration_minutes: number;
  category: string;
  tone: ServiceTone | null;
  image_url: string | null;
  image_urls: string[] | null;
  /** @deprecated Prefer price_min / price_max. */
  price: number | null;
  price_min: number | null;
  price_max: number | null;
  price_unit: PriceUnit | null;
  service_type: ServiceType;
  requires_consultation: boolean;
  included_items: string[] | null;
  source: ServiceSource;
  is_active: boolean;
  /** ISO-8601 datetime string from JSON serialization. */
  created_at: string | null;
};

export type BulkReplaceServicesRequest = {
  services: ServiceCreate[];
  amenities?: string[];
};

export type BulkReplaceServicesResponse = {
  tenant_id: string;
  services: ServiceOut[];
  amenities: string[];
  /** ISO-8601 datetime string from JSON serialization. */
  onboarding_completed_at: string | null;
};

export type ListTenantServicesResponse = {
  tenant_id: string;
  services: ServiceOut[];
  amenities: string[];
};

/** More specific than Python dict[str, Any]; closed day is null. */
export type BusinessHoursDay = { open: string; close: string } | null;

export type BusinessHoursPayload = Record<string, BusinessHoursDay>;

export type UpdateBusinessHoursRequest = {
  business_hours: BusinessHoursPayload;
};

export type UpdateBusinessHoursResponse = {
  tenant_id: string;
  business_hours: BusinessHoursPayload;
  /** ISO-8601 datetime string from JSON serialization. */
  onboarding_completed_at: string | null;
};

export type GetBusinessHoursResponse = {
  tenant_id: string;
  business_hours: BusinessHoursPayload | null;
};
