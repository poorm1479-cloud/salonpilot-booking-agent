import type { ServiceCatalogItem } from "@shared/onboarding";
import { PriceUnit, ServiceSource, ServiceType } from "@shared/services";
import type { ServiceCreate } from "@shared/services";

export type EditableService = {
  key: string;
  name: string;
  category: string;
  price_min: string;
  price_max: string;
  duration_min: string;
  requires_consultation: boolean;
  price_unit: ServiceCatalogItem["price_unit"];
  service_type: ServiceCatalogItem["service_type"];
  source: ServiceSource.manual | ServiceSource.ai_extracted;
  isNew: boolean;
};

export function newServiceKey(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function emptyService(): EditableService {
  return {
    key: newServiceKey(),
    name: "",
    category: "General",
    price_min: "",
    price_max: "",
    duration_min: "60",
    requires_consultation: false,
    price_unit: null,
    service_type: ServiceType.core,
    source: ServiceSource.manual,
    isNew: true,
  };
}

export function catalogToEditable(
  items: ServiceCatalogItem[],
): EditableService[] {
  return items.map((item) => ({
    key: newServiceKey(),
    name: item.name,
    category: item.category || "General",
    price_min: item.price_min != null ? String(item.price_min) : "",
    price_max: item.price_max != null ? String(item.price_max) : "",
    duration_min:
      item.duration_min != null ? String(item.duration_min) : "60",
    requires_consultation: Boolean(item.requires_consultation),
    price_unit: item.price_unit ?? null,
    service_type: item.service_type,
    source: ServiceSource.ai_extracted,
    isNew: false,
  }));
}

function parseOptionalNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

function inferPriceUnit(row: EditableService): ServiceCreate["price_unit"] {
  if (row.price_unit) {
    return row.price_unit;
  }
  if (row.requires_consultation) {
    return PriceUnit.consultation_required;
  }
  const min = parseOptionalNumber(row.price_min);
  const max = parseOptionalNumber(row.price_max);
  if (min != null && max != null && min !== max) {
    return PriceUnit.range;
  }
  if (min != null && max == null) {
    return PriceUnit.starting_at;
  }
  if (min != null && max != null && min === max) {
    return PriceUnit.fixed;
  }
  return null;
}

export function toServiceCreate(row: EditableService): ServiceCreate {
  const duration = Number(row.duration_min);
  const priceMin = parseOptionalNumber(row.price_min);
  const priceMax = parseOptionalNumber(row.price_max);
  return {
    name: row.name.trim() || "Untitled",
    duration_minutes: Number.isFinite(duration) && duration > 0 ? duration : 60,
    category: row.category.trim() || "General",
    price: priceMin,
    price_min: priceMin,
    price_max: priceMax,
    price_unit: inferPriceUnit(row),
    service_type: row.service_type,
    requires_consultation: row.requires_consultation,
    included_items: null,
    source: row.source,
    is_active: true,
  };
}

export function validateEditableServices(
  rows: EditableService[],
): string | null {
  const named = rows.filter((row) => row.name.trim());
  if (named.length === 0) {
    return "Add at least one service with a name.";
  }
  for (const row of named) {
    const duration = Number(row.duration_min);
    if (!Number.isFinite(duration) || duration <= 0) {
      return `“${row.name.trim()}” needs a duration in minutes.`;
    }
  }
  return null;
}
