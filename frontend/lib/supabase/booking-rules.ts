/** Direct Supabase access for tenant booking rules (RLS). Not an HTTP API. */
import { SignupApiError } from "@/lib/http/signup";
import type { SupabaseClient } from "@supabase/supabase-js";

export type BookingRulesSettings = {
  bufferMinutes: number | null;
  advanceDays: number;
  autoConfirm: boolean;
  cancellationHours: number;
};

export type TenantBookingRules = BookingRulesSettings & {
  tenant_id: string;
};

export type TenantBookingRulesPatch = Partial<BookingRulesSettings>;

export const BOOKING_RULES_CHANGE_EVENT = "salonpilot:booking-rules-change";

export const DEFAULT_BOOKING_RULES: BookingRulesSettings = {
  bufferMinutes: null,
  advanceDays: 30,
  autoConfirm: false,
  cancellationHours: 24,
};

const BUFFER_OPTIONS: Array<number | null> = [null, 5, 10, 15, 30];
const ADVANCE_OPTIONS = [7, 14, 30, 60, 90];
const CANCELLATION_OPTIONS = [12, 24, 48, 72];

const LEGACY_STORAGE_PREFIX = "salonpilot:booking-rules:";

function storageKey(tenantId: string): string {
  return `${LEGACY_STORAGE_PREFIX}${tenantId}`;
}

/** One-time read of pre-Supabase localStorage rules (migrated on first DB create). */
export function readLegacyBookingRulesSettings(
  tenantId: string,
): BookingRulesSettings | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(storageKey(tenantId));
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<BookingRulesSettings>;
    return {
      bufferMinutes:
        parsed.bufferMinutes === undefined
          ? DEFAULT_BOOKING_RULES.bufferMinutes
          : parsed.bufferMinutes,
      advanceDays:
        typeof parsed.advanceDays === "number"
          ? parsed.advanceDays
          : DEFAULT_BOOKING_RULES.advanceDays,
      autoConfirm:
        typeof parsed.autoConfirm === "boolean"
          ? parsed.autoConfirm
          : DEFAULT_BOOKING_RULES.autoConfirm,
      cancellationHours:
        typeof parsed.cancellationHours === "number"
          ? parsed.cancellationHours
          : DEFAULT_BOOKING_RULES.cancellationHours,
    };
  } catch {
    return null;
  }
}

function clearLegacyBookingRulesSettings(tenantId: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.removeItem(storageKey(tenantId));
  } catch {
    // ignore
  }
}

function coerceSettings(
  tenantId: string,
  row: Record<string, unknown> | null,
): TenantBookingRules {
  const bufferRaw = row?.buffer_minutes;
  return {
    tenant_id: tenantId,
    bufferMinutes:
      bufferRaw === null || bufferRaw === undefined
        ? null
        : typeof bufferRaw === "number"
          ? bufferRaw
          : DEFAULT_BOOKING_RULES.bufferMinutes,
    advanceDays:
      typeof row?.advance_days === "number"
        ? row.advance_days
        : DEFAULT_BOOKING_RULES.advanceDays,
    autoConfirm:
      typeof row?.auto_confirm_enabled === "boolean"
        ? row.auto_confirm_enabled
        : DEFAULT_BOOKING_RULES.autoConfirm,
    cancellationHours:
      typeof row?.cancellation_hours === "number"
        ? row.cancellation_hours
        : DEFAULT_BOOKING_RULES.cancellationHours,
  };
}

function toDbRow(settings: BookingRulesSettings): Record<string, unknown> {
  return {
    buffer_minutes: settings.bufferMinutes,
    advance_days: settings.advanceDays,
    auto_confirm_enabled: settings.autoConfirm,
    cancellation_hours: settings.cancellationHours,
  };
}

function toDbPatch(patch: TenantBookingRulesPatch): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (patch.bufferMinutes !== undefined) {
    out.buffer_minutes = patch.bufferMinutes;
  }
  if (patch.advanceDays !== undefined) {
    out.advance_days = patch.advanceDays;
  }
  if (patch.autoConfirm !== undefined) {
    out.auto_confirm_enabled = patch.autoConfirm;
  }
  if (patch.cancellationHours !== undefined) {
    out.cancellation_hours = patch.cancellationHours;
  }
  return out;
}

const SELECT_COLS =
  "tenant_id, buffer_minutes, advance_days, auto_confirm_enabled, cancellation_hours";

function dispatchBookingRulesChange(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(new CustomEvent(BOOKING_RULES_CHANGE_EVENT));
}

/** Load settings, inserting default (or legacy localStorage) row on first visit. */
export async function getOrCreateTenantBookingRules(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<TenantBookingRules> {
  const { data, error } = await supabase
    .from("tenant_booking_rules")
    .select(SELECT_COLS)
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (error) {
    throw new SignupApiError(error.message);
  }
  if (data) {
    return coerceSettings(tenantId, data as Record<string, unknown>);
  }

  const legacy = readLegacyBookingRulesSettings(tenantId);
  const seed = legacy ?? DEFAULT_BOOKING_RULES;

  const { data: inserted, error: insertError } = await supabase
    .from("tenant_booking_rules")
    .insert({ tenant_id: tenantId, ...toDbRow(seed) })
    .select(SELECT_COLS)
    .single();

  if (insertError) {
    const { data: again, error: againError } = await supabase
      .from("tenant_booking_rules")
      .select(SELECT_COLS)
      .eq("tenant_id", tenantId)
      .maybeSingle();
    if (againError) {
      throw new SignupApiError(againError.message);
    }
    if (again) {
      return coerceSettings(tenantId, again as Record<string, unknown>);
    }
    throw new SignupApiError(insertError.message);
  }

  if (legacy) {
    clearLegacyBookingRulesSettings(tenantId);
  }

  return coerceSettings(tenantId, inserted as Record<string, unknown>);
}

export async function updateTenantBookingRules(
  supabase: SupabaseClient,
  tenantId: string,
  patch: TenantBookingRulesPatch,
): Promise<TenantBookingRules> {
  const dbPatch = toDbPatch(patch);
  const { data, error } = await supabase
    .from("tenant_booking_rules")
    .update(dbPatch)
    .eq("tenant_id", tenantId)
    .select(SELECT_COLS)
    .maybeSingle();

  if (error) {
    throw new SignupApiError(error.message);
  }
  if (!data) {
    await getOrCreateTenantBookingRules(supabase, tenantId);
    const { data: retried, error: retryError } = await supabase
      .from("tenant_booking_rules")
      .update(dbPatch)
      .eq("tenant_id", tenantId)
      .select(SELECT_COLS)
      .single();
    if (retryError) {
      throw new SignupApiError(retryError.message);
    }
    dispatchBookingRulesChange();
    return coerceSettings(tenantId, retried as Record<string, unknown>);
  }

  dispatchBookingRulesChange();
  return coerceSettings(tenantId, data as Record<string, unknown>);
}

export function formatBufferLabel(minutes: number | null): string {
  if (minutes === null || minutes <= 0) {
    return "Off";
  }
  return `${minutes} min`;
}

export function formatAdvanceLabel(days: number): string {
  return `${days} day${days === 1 ? "" : "s"}`;
}

export function formatCancellationLabel(hours: number): string {
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

export function summarizeBookingRules(settings: BookingRulesSettings): string {
  const buffer = formatBufferLabel(settings.bufferMinutes);
  const advance = formatAdvanceLabel(settings.advanceDays);
  return `Buffer ${buffer.toLowerCase()} · ${advance} ahead`;
}

export function nextBufferMinutes(current: number | null): number | null {
  const index = BUFFER_OPTIONS.indexOf(current);
  if (index === -1) {
    return DEFAULT_BOOKING_RULES.bufferMinutes;
  }
  return BUFFER_OPTIONS[(index + 1) % BUFFER_OPTIONS.length] ?? null;
}

export function nextAdvanceDays(current: number): number {
  const index = ADVANCE_OPTIONS.indexOf(current);
  if (index === -1) {
    return DEFAULT_BOOKING_RULES.advanceDays;
  }
  return ADVANCE_OPTIONS[(index + 1) % ADVANCE_OPTIONS.length] ?? current;
}

export function nextCancellationHours(current: number): number {
  const index = CANCELLATION_OPTIONS.indexOf(current);
  if (index === -1) {
    return DEFAULT_BOOKING_RULES.cancellationHours;
  }
  return (
    CANCELLATION_OPTIONS[(index + 1) % CANCELLATION_OPTIONS.length] ?? current
  );
}
