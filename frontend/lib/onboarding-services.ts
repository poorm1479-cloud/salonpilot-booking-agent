import type { ServiceCatalogItem } from "@shared/onboarding";
import { PriceUnit, ServiceSource, ServiceType } from "@shared/services";
import type { ServiceCreate, ServiceOut, ServiceTone } from "@shared/services";
import { bookingToneFromCategory } from "@/lib/supabase/bookings";

export type EditableService = {
  key: string;
  name: string;
  category: string;
  tone: ServiceTone | null;
  image_urls: string[];
  price_min: string;
  price_max: string;
  duration_min: string;
  requires_consultation: boolean;
  price_unit: ServiceCatalogItem["price_unit"];
  service_type: ServiceCatalogItem["service_type"];
  source: ServiceSource.manual | ServiceSource.ai_extracted;
  isNew: boolean;
};

export function normalizeServiceImageUrls(row: {
  image_urls?: string[] | null;
  image_url?: string | null;
}): string[] {
  if (row.image_urls?.length) {
    return row.image_urls.filter((url) => url.trim());
  }
  const single = row.image_url?.trim();
  return single ? [single] : [];
}

export function newServiceKey(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function emptyService(): EditableService {
  return {
    key: newServiceKey(),
    name: "",
    category: "General",
    tone: null,
    image_urls: [],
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
    tone: null,
    image_urls: [],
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

export type SettingsServiceRow = Pick<
  ServiceOut,
  | "id"
  | "name"
  | "category"
  | "tone"
  | "image_url"
  | "image_urls"
  | "duration_minutes"
  | "price"
  | "price_min"
  | "price_max"
  | "price_unit"
  | "service_type"
  | "requires_consultation"
  | "source"
>;

export function serviceRowsToEditable(
  items: SettingsServiceRow[],
): EditableService[] {
  return items.map((item) => {
    const priceMin =
      item.price_min ?? (item.price != null ? item.price : null);
    const source =
      item.source === ServiceSource.ai_extracted
        ? ServiceSource.ai_extracted
        : ServiceSource.manual;
    return {
      key: item.id,
      name: item.name,
      category: item.category || "General",
      tone: item.tone ?? null,
      image_urls: normalizeServiceImageUrls(item),
      price_min: priceMin != null ? String(priceMin) : "",
      price_max: item.price_max != null ? String(item.price_max) : "",
      duration_min:
        item.duration_minutes > 0 ? String(item.duration_minutes) : "60",
      requires_consultation: Boolean(item.requires_consultation),
      price_unit: item.price_unit ?? null,
      service_type: item.service_type ?? ServiceType.core,
      source,
      isNew: false,
    };
  });
}

function formatMoney(value: number): string {
  if (Number.isInteger(value)) {
    return `$${value}`;
  }
  return `$${value.toFixed(2)}`;
}

/** Compact subtitle for Settings hub, e.g. "4 services · $45 – $200". */
export function summarizeServices(
  items: Array<{
    price?: number | null;
    price_min?: number | null;
    price_max?: number | null;
  }>,
): string {
  const count = items.length;
  if (count === 0) {
    return "No services yet";
  }
  const label = `${count} service${count === 1 ? "" : "s"}`;

  const amounts: number[] = [];
  for (const item of items) {
    const min = item.price_min ?? item.price;
    const max = item.price_max ?? item.price_min ?? item.price;
    if (min != null && Number.isFinite(min)) {
      amounts.push(min);
    }
    if (max != null && Number.isFinite(max)) {
      amounts.push(max);
    }
  }
  if (amounts.length === 0) {
    return label;
  }
  const lo = Math.min(...amounts);
  const hi = Math.max(...amounts);
  if (lo === hi) {
    return `${label} · ${formatMoney(lo)}`;
  }
  return `${label} · ${formatMoney(lo)} – ${formatMoney(hi)}`;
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
  const category = row.category.trim() || "General";
  const imageUrls = row.image_urls.map((url) => url.trim()).filter(Boolean);
  return {
    name: row.name.trim() || "Untitled",
    duration_minutes: Number.isFinite(duration) && duration > 0 ? duration : 60,
    category,
    tone: row.tone ?? bookingToneFromCategory(category),
    image_urls: imageUrls.length > 0 ? imageUrls : null,
    image_url: imageUrls[0] ?? null,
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
