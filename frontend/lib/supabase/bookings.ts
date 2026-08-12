/** Direct Supabase access for dashboard bookings/calendar (RLS). Not an HTTP API. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { SERVICE_TONES, type ServiceTone } from "@shared/services";

export type BookingTone = ServiceTone;

export type CalendarBookingStatus = "confirmed" | "held";

export type CalendarBooking = {
  id: string;
  clientId: string | null;
  clientName: string;
  serviceName: string;
  startMin: number;
  endMin: number;
  /** Local calendar date in tenant timezone: YYYY-MM-DD */
  dateKey: string;
  tone: BookingTone;
  status: CalendarBookingStatus;
};

export type DayBookingMeta = {
  count: number;
  tones: BookingTone[];
};

export type TenantCalendarContext = {
  tenantId: string;
  timezone: string;
  businessHours: Record<string, unknown> | null;
};

export type DayWindow = {
  dayStartMin: number;
  dayEndMin: number;
  closed: boolean;
};

export const BOOKING_TONES: BookingTone[] = [...SERVICE_TONES];
const WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const DEFAULT_OPEN_MIN = 9 * 60;
const DEFAULT_CLOSE_MIN = 17 * 60;

/** Fixed day timeline canvas — 6:00 AM through 11:00 PM. */
export const TIMELINE_CANVAS_START_MIN = 6 * 60;
export const TIMELINE_CANVAS_END_MIN = 23 * 60 + 60;

export function timelineCanvasBounds(): {
  dayStartMin: number;
  dayEndMin: number;
} {
  return {
    dayStartMin: TIMELINE_CANVAS_START_MIN,
    dayEndMin: TIMELINE_CANVAS_END_MIN,
  };
}

/** Ranges outside operating hours within the timeline canvas. */
export function closedBandsForDay(
  canvasStartMin: number,
  canvasEndMin: number,
  window: DayWindow,
): Array<{ startMin: number; endMin: number }> {
  if (canvasEndMin <= canvasStartMin) {
    return [];
  }
  if (window.closed) {
    return [{ startMin: canvasStartMin, endMin: canvasEndMin }];
  }
  const bands: Array<{ startMin: number; endMin: number }> = [];
  if (window.dayStartMin > canvasStartMin) {
    bands.push({
      startMin: canvasStartMin,
      endMin: Math.min(window.dayStartMin, canvasEndMin),
    });
  }
  if (window.dayEndMin < canvasEndMin) {
    bands.push({
      startMin: Math.max(window.dayEndMin, canvasStartMin),
      endMin: canvasEndMin,
    });
  }
  return bands.filter((band) => band.endMin > band.startMin);
}

export function isWithinOperatingHours(
  window: DayWindow,
  startMin: number,
  durationMin = 5,
): boolean {
  if (window.closed) {
    return false;
  }
  return (
    startMin >= window.dayStartMin &&
    startMin + durationMin <= window.dayEndMin
  );
}
const FALLBACK_TIMEZONE = "America/New_York";

type CustomerEmbed = { name: string | null };
type ServiceEmbed = {
  name: string | null;
  duration_minutes: number | null;
  category?: string | null;
  tone?: string | null;
};

type BookingRow = {
  id: string;
  customer_id: string | null;
  start_time: string;
  end_time: string;
  status: string;
  customers: CustomerEmbed | CustomerEmbed[] | null;
  services: ServiceEmbed | ServiceEmbed[] | null;
};

export class BookingsApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BookingsApiError";
  }
}

function hashToneIndex(value: string, modulo: number): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash % modulo;
}

function isBookingTone(value: string | null | undefined): value is BookingTone {
  return (
    typeof value === "string" &&
    (SERVICE_TONES as readonly string[]).includes(value)
  );
}

/** Stable category → color mapping (same category = same color). */
export function bookingToneFromCategory(category: string): BookingTone {
  const key = category.trim().toLowerCase() || "general";
  return BOOKING_TONES[hashToneIndex(key, BOOKING_TONES.length)]!;
}

/** @deprecated Prefer bookingToneFromCategory for category-based coloring. */
export function bookingToneFromService(serviceName: string): BookingTone {
  const key = serviceName.trim().toLowerCase() || "service";
  return BOOKING_TONES[hashToneIndex(key, BOOKING_TONES.length)]!;
}

export function resolveBookingTone(input: {
  tone?: string | null;
  category?: string | null;
  serviceName?: string | null;
}): BookingTone {
  if (isBookingTone(input.tone)) {
    return input.tone;
  }
  if (input.category?.trim()) {
    return bookingToneFromCategory(input.category);
  }
  return bookingToneFromService(input.serviceName ?? "service");
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function dateKeyFromLocalDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function dateFromDateKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year!, (month ?? 1) - 1, day ?? 1, 0, 0, 0, 0);
}

export function monthBoundsUtc(viewMonth: Date): { fromIso: string; toIso: string } {
  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  // Pad a couple days so timezone edges still land in the fetched window.
  const from = new Date(Date.UTC(year, month, -1, 0, 0, 0));
  const to = new Date(Date.UTC(year, month + 1, 2, 0, 0, 0));
  return { fromIso: from.toISOString(), toIso: to.toISOString() };
}

/** UTC window for a local date key, padded ±1 day for timezone edges. */
export function dayBoundsUtc(dateKey: string): { fromIso: string; toIso: string } {
  const [year, month, day] = dateKey.split("-").map(Number);
  const from = new Date(Date.UTC(year!, (month ?? 1) - 1, (day ?? 1) - 1, 0, 0, 0));
  const to = new Date(Date.UTC(year!, (month ?? 1) - 1, (day ?? 1) + 2, 0, 0, 0));
  return { fromIso: from.toISOString(), toIso: to.toISOString() };
}

function unwrapOne<T>(value: T | T[] | null | undefined): T | null {
  if (!value) {
    return null;
  }
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function zonedParts(
  iso: string,
  timeZone: string,
): { dateKey: string; hour: number; minute: number } | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value;

  const year = get("year");
  const month = get("month");
  const day = get("day");
  let hour = Number(get("hour"));
  const minute = Number(get("minute"));
  if (!year || !month || !day || !Number.isFinite(hour) || !Number.isFinite(minute)) {
    return null;
  }
  // Some engines report midnight as 24:00.
  if (hour === 24) {
    hour = 0;
  }
  return {
    dateKey: `${year}-${pad2(Number(month))}-${pad2(Number(day))}`,
    hour,
    minute,
  };
}

export function nowInTimeZone(timeZone: string): { dateKey: string; minutes: number } {
  const parts = zonedParts(new Date().toISOString(), timeZone);
  if (!parts) {
    const now = new Date();
    return {
      dateKey: dateKeyFromLocalDate(now),
      minutes: now.getHours() * 60 + now.getMinutes(),
    };
  }
  return {
    dateKey: parts.dateKey,
    minutes: parts.hour * 60 + parts.minute,
  };
}

function parseHhMmToMin(raw: unknown): number | null {
  if (typeof raw !== "string") {
    return null;
  }
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!match) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (
    !Number.isFinite(hour) ||
    !Number.isFinite(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  return hour * 60 + minute;
}

function dayEntryForDate(
  businessHours: Record<string, unknown> | null,
  date: Date,
): unknown {
  if (!businessHours) {
    return undefined;
  }
  const key = WEEKDAY_KEYS[date.getDay() === 0 ? 6 : date.getDay() - 1];
  if (!(key in businessHours)) {
    return undefined;
  }
  return businessHours[key];
}

/** Resolve open/close minutes for a local calendar date. */
export function resolveDayWindow(
  businessHours: Record<string, unknown> | null,
  date: Date,
): DayWindow {
  const entry = dayEntryForDate(businessHours, date);

  if (entry === undefined) {
    return {
      dayStartMin: DEFAULT_OPEN_MIN,
      dayEndMin: DEFAULT_CLOSE_MIN,
      closed: false,
    };
  }
  if (entry === null) {
    return {
      dayStartMin: DEFAULT_OPEN_MIN,
      dayEndMin: DEFAULT_CLOSE_MIN,
      closed: true,
    };
  }

  if (Array.isArray(entry) && entry.length >= 2) {
    const open = parseHhMmToMin(entry[0]);
    const close = parseHhMmToMin(entry[1]);
    if (open === null || close === null || close <= open) {
      return {
        dayStartMin: DEFAULT_OPEN_MIN,
        dayEndMin: DEFAULT_CLOSE_MIN,
        closed: false,
      };
    }
    return { dayStartMin: open, dayEndMin: close, closed: false };
  }

  if (typeof entry === "object") {
    const row = entry as Record<string, unknown>;
    if (row.closed === true) {
      return {
        dayStartMin: DEFAULT_OPEN_MIN,
        dayEndMin: DEFAULT_CLOSE_MIN,
        closed: true,
      };
    }
    const open = parseHhMmToMin(row.open);
    const close = parseHhMmToMin(row.close);
    if (open === null || close === null || close <= open) {
      return {
        dayStartMin: DEFAULT_OPEN_MIN,
        dayEndMin: DEFAULT_CLOSE_MIN,
        closed: false,
      };
    }
    return { dayStartMin: open, dayEndMin: close, closed: false };
  }

  return {
    dayStartMin: DEFAULT_OPEN_MIN,
    dayEndMin: DEFAULT_CLOSE_MIN,
    closed: false,
  };
}

/** Expand window to hour edges and include all bookings on the day. */
export function canvasWindowForDay(
  window: DayWindow,
  bookings: CalendarBooking[],
  includeMin: number | null = null,
): { dayStartMin: number; dayEndMin: number } {
  let start = window.dayStartMin;
  let end = window.dayEndMin;
  for (const booking of bookings) {
    start = Math.min(start, booking.startMin);
    end = Math.max(end, booking.endMin);
  }
  if (includeMin !== null) {
    start = Math.min(start, includeMin);
    end = Math.max(end, includeMin + 1);
  }
  start = Math.floor(start / 60) * 60;
  end = Math.ceil(end / 60) * 60;
  if (end <= start) {
    end = start + 60;
  }
  return { dayStartMin: start, dayEndMin: end };
}

function mapBooking(row: BookingRow, timeZone: string): CalendarBooking | null {
  if (row.status !== "confirmed" && row.status !== "held") {
    return null;
  }
  const start = zonedParts(row.start_time, timeZone);
  if (!start) {
    return null;
  }

  const service = unwrapOne(row.services);
  const customer = unwrapOne(row.customers);
  const serviceName = service?.name?.trim() || "Appointment";
  const clientName =
    customer?.name?.trim() ||
    (row.customer_id ? "Client" : "Guest");

  const startMs = new Date(row.start_time).getTime();
  const endMs = new Date(row.end_time).getTime();
  let durationMin =
    Number.isFinite(startMs) && Number.isFinite(endMs)
      ? Math.round((endMs - startMs) / 60_000)
      : 0;
  if (durationMin <= 0) {
    durationMin = service?.duration_minutes && service.duration_minutes > 0
      ? service.duration_minutes
      : 30;
  }

  const startMin = start.hour * 60 + start.minute;
  return {
    id: row.id,
    clientId: row.customer_id,
    clientName,
    serviceName,
    startMin,
    endMin: startMin + durationMin,
    dateKey: start.dateKey,
    tone: resolveBookingTone({
      tone: service?.tone,
      category: service?.category,
      serviceName,
    }),
    status: row.status,
  };
}

export async function getTenantCalendarContext(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<TenantCalendarContext> {
  const boot = await getTenantDashboardBoot(supabase, tenantId);
  return {
    tenantId: boot.tenantId,
    timezone: boot.timezone,
    businessHours: boot.businessHours,
  };
}

export type TenantDashboardBoot = TenantCalendarContext & {
  studioName: string | null;
};

/** Single tenants row read for shell + calendar boot. */
export async function getTenantDashboardBoot(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<TenantDashboardBoot> {
  const { data, error } = await supabase
    .from("tenants")
    .select("id, name, timezone, business_hours")
    .eq("id", tenantId)
    .maybeSingle();

  if (error) {
    throw new BookingsApiError(error.message);
  }
  if (!data) {
    throw new BookingsApiError("Salon not found.");
  }

  const row = data as {
    id: string;
    name: string | null;
    timezone: string | null;
    business_hours: Record<string, unknown> | null;
  };

  return {
    tenantId: row.id,
    studioName: row.name?.trim() || null,
    timezone: row.timezone?.trim() || FALLBACK_TIMEZONE,
    businessHours:
      row.business_hours && typeof row.business_hours === "object"
        ? row.business_hours
        : null,
  };
}

export async function listBookingsInRange(
  supabase: SupabaseClient,
  tenantId: string,
  fromIso: string,
  toIso: string,
  timeZone: string,
): Promise<CalendarBooking[]> {
  const { data, error } = await supabase
    .from("bookings")
    .select(
      `
      id,
      customer_id,
      start_time,
      end_time,
      status,
      customers ( name ),
      services ( name, duration_minutes, category, tone )
    `,
    )
    .eq("tenant_id", tenantId)
    .in("status", ["confirmed", "held"])
    .gte("start_time", fromIso)
    .lt("start_time", toIso)
    .order("start_time", { ascending: true });

  if (error) {
    throw new BookingsApiError(error.message);
  }

  const bookings: CalendarBooking[] = [];
  for (const row of (data as BookingRow[] | null) ?? []) {
    const mapped = mapBooking(row, timeZone);
    if (mapped) {
      bookings.push(mapped);
    }
  }
  return bookings;
}

export function filterBookingsForDateKey(
  bookings: CalendarBooking[],
  dateKey: string,
): CalendarBooking[] {
  return bookings
    .filter((booking) => booking.dateKey === dateKey)
    .sort((a, b) => a.startMin - b.startMin);
}

export function aggregateDayMeta(
  bookings: CalendarBooking[],
): Record<string, DayBookingMeta> {
  const meta: Record<string, DayBookingMeta> = {};
  for (const booking of bookings) {
    const existing = meta[booking.dateKey];
    if (!existing) {
      meta[booking.dateKey] = {
        count: 1,
        tones: [booking.tone],
      };
      continue;
    }
    existing.count += 1;
    if (!existing.tones.includes(booking.tone) && existing.tones.length < 3) {
      existing.tones.push(booking.tone);
    }
  }
  return meta;
}

export function dayMetaForMonthDom(
  metaByDateKey: Record<string, DayBookingMeta>,
  viewMonth: Date,
): Record<number, DayBookingMeta> {
  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const prefix = `${year}-${pad2(month + 1)}-`;
  const out: Record<number, DayBookingMeta> = {};
  for (const [dateKey, meta] of Object.entries(metaByDateKey)) {
    if (!dateKey.startsWith(prefix)) {
      continue;
    }
    const day = Number(dateKey.slice(-2));
    if (Number.isFinite(day)) {
      out[day] = meta;
    }
  }
  return out;
}

export function formatClock(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  if (m === 0) {
    return `${h12} ${ampm}`;
  }
  return `${h12}:${String(m).padStart(2, "0")} ${ampm}`;
}

export function formatTimeRange(startMin: number, endMin: number): string {
  function part(min: number): string {
    const h = Math.floor(min / 60);
    const m = min % 60;
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${String(m).padStart(2, "0")}`;
  }
  return `${part(startMin)}–${part(endMin)}`;
}

export function formatTimeRange24(startMin: number, endMin: number): string {
  function part(min: number): string {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }
  return `${part(startMin)}–${part(endMin)}`;
}

export function hourLabel(min: number): string {
  const h = Math.floor(min / 60);
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12} ${ampm}`;
}

export type CalendarService = {
  id: string;
  name: string;
  category: string;
  durationMinutes: number;
};

export type CalendarStaff = {
  id: string;
  name: string;
};

export type CreateBookingInput = {
  serviceId: string;
  customerId: string;
  /** Tenant-local calendar date: YYYY-MM-DD */
  dateKey: string;
  /** Minutes from local midnight in the tenant timezone */
  startMin: number;
  /**
   * Optional staff assignment. Solo salons omit this and we resolve
   * the first active staff row (same behavior as the voice agent).
   */
  staffId?: string;
  /** Defaults to the selected service duration when omitted. */
  durationMinutes?: number;
};

function wallTimeOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value;

  const year = Number(get("year"));
  const month = Number(get("month"));
  const day = Number(get("day"));
  let hour = Number(get("hour"));
  const minute = Number(get("minute"));
  const second = Number(get("second"));
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day) ||
    !Number.isFinite(hour) ||
    !Number.isFinite(minute) ||
    !Number.isFinite(second)
  ) {
    return 0;
  }
  if (hour === 24) {
    hour = 0;
  }
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  return asUtc - instant.getTime();
}

/** Convert a tenant-local date + time-of-day into a UTC ISO timestamp. */
export function localDateTimeToUtcIso(
  dateKey: string,
  startMin: number,
  timeZone: string,
): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    throw new BookingsApiError("Invalid booking date.");
  }
  if (
    !Number.isFinite(startMin) ||
    startMin < 0 ||
    startMin >= 24 * 60 ||
    !Number.isInteger(startMin)
  ) {
    throw new BookingsApiError("Invalid booking time.");
  }

  const [year, month, day] = dateKey.split("-").map(Number);
  const hour = Math.floor(startMin / 60);
  const minute = startMin % 60;
  // Treat the wall clock as UTC, then subtract the zone offset at that instant.
  let utcMs = Date.UTC(year!, month! - 1, day!, hour, minute, 0);
  const offset = wallTimeOffsetMs(new Date(utcMs), timeZone);
  utcMs -= offset;
  const offset2 = wallTimeOffsetMs(new Date(utcMs), timeZone);
  if (offset2 !== offset) {
    utcMs = Date.UTC(year!, month! - 1, day!, hour, minute, 0) - offset2;
  }
  return new Date(utcMs).toISOString();
}

export function minutesToTimeInputValue(startMin: number): string {
  return `${pad2(Math.floor(startMin / 60))}:${pad2(startMin % 60)}`;
}

export function parseTimeInputToMin(value: string): number | null {
  return parseHhMmToMin(value);
}

export async function listActiveServices(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<CalendarService[]> {
  const { data, error } = await supabase
    .from("services")
    .select("id, name, category, duration_minutes")
    .eq("tenant_id", tenantId)
    .eq("is_active", true)
    .order("category", { ascending: true })
    .order("name", { ascending: true });

  if (error) {
    throw new BookingsApiError(error.message);
  }

  return (
    (
      data as
        | {
            id: string;
            name: string | null;
            category: string | null;
            duration_minutes: number;
          }[]
        | null
    ) ?? []
  ).map((row) => ({
    id: row.id,
    name: row.name?.trim() || "Service",
    category: row.category?.trim() || "General",
    durationMinutes:
      row.duration_minutes > 0 ? row.duration_minutes : 30,
  }));
}

export type SettingsServiceRecord = {
  id: string;
  name: string;
  category: string;
  duration_minutes: number;
  price: number | null;
  price_min: number | null;
  price_max: number | null;
  price_unit: string | null;
  service_type: string;
  requires_consultation: boolean;
  source: string;
};

export async function listSettingsServices(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<SettingsServiceRecord[]> {
  const { data, error } = await supabase
    .from("services")
    .select(
      `
      id,
      name,
      category,
      duration_minutes,
      price,
      price_min,
      price_max,
      price_unit,
      service_type,
      requires_consultation,
      source
    `,
    )
    .eq("tenant_id", tenantId)
    .eq("is_active", true)
    .order("category", { ascending: true })
    .order("name", { ascending: true });

  if (error) {
    throw new BookingsApiError(error.message);
  }

  return (
    (
      data as
        | {
            id: string;
            name: string | null;
            category: string | null;
            duration_minutes: number;
            price: number | null;
            price_min: number | null;
            price_max: number | null;
            price_unit: string | null;
            service_type: string | null;
            requires_consultation: boolean | null;
            source: string | null;
          }[]
        | null
    ) ?? []
  ).map((row) => ({
    id: row.id,
    name: row.name?.trim() || "Service",
    category: row.category?.trim() || "General",
    duration_minutes:
      row.duration_minutes > 0 ? row.duration_minutes : 60,
    price: row.price,
    price_min: row.price_min,
    price_max: row.price_max,
    price_unit: row.price_unit,
    service_type: row.service_type?.trim() || "core",
    requires_consultation: Boolean(row.requires_consultation),
    source: row.source?.trim() || "manual",
  }));
}

export async function getTenantStudioName(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from("tenants")
    .select("name")
    .eq("id", tenantId)
    .maybeSingle();

  if (error) {
    throw new BookingsApiError(error.message);
  }
  const name = (data as { name: string | null } | null)?.name?.trim();
  return name || null;
}

export async function getTenantAmenities(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<string[]> {
  const { data, error } = await supabase
    .from("tenants")
    .select("amenities")
    .eq("id", tenantId)
    .maybeSingle();

  if (error) {
    throw new BookingsApiError(error.message);
  }
  const raw = (data as { amenities: unknown } | null)?.amenities;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.map((item) => String(item)).filter(Boolean);
}

/**
 * Resolve the staff row used for solo-stylist bookings.
 * Accepts an explicit staffId later when multi-stylist UI ships.
 */
export async function resolveBookingStaffId(
  supabase: SupabaseClient,
  tenantId: string,
  staffId?: string,
): Promise<CalendarStaff> {
  if (staffId) {
    const { data, error } = await supabase
      .from("staff")
      .select("id, name")
      .eq("tenant_id", tenantId)
      .eq("id", staffId)
      .eq("is_active", true)
      .maybeSingle();

    if (error) {
      throw new BookingsApiError(error.message);
    }
    if (!data) {
      throw new BookingsApiError("Selected staff is not available.");
    }
    const row = data as { id: string; name: string | null };
    return { id: row.id, name: row.name?.trim() || "Staff" };
  }

  const { data, error } = await supabase
    .from("staff")
    .select("id, name")
    .eq("tenant_id", tenantId)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new BookingsApiError(error.message);
  }
  if (!data) {
    throw new BookingsApiError(
      "No active staff found for this salon. Finish onboarding first.",
    );
  }
  const row = data as { id: string; name: string | null };
  return { id: row.id, name: row.name?.trim() || "Staff" };
}

function throwBookingWriteError(error: {
  code?: string;
  message: string;
  details?: string;
}): never {
  const combined = `${error.message} ${error.details ?? ""}`.toLowerCase();
  if (
    error.code === "23P01" ||
    combined.includes("no_overlapping_bookings") ||
    combined.includes("exclusion")
  ) {
    throw new BookingsApiError(
      "That time overlaps another booking. Pick a different slot.",
    );
  }
  if (error.code === "42501" || /row-level security/i.test(error.message)) {
    throw new BookingsApiError(
      "You don't have access to change bookings for this salon. Refresh or sign in again.",
    );
  }
  throw new BookingsApiError(error.message);
}

export async function createBooking(
  supabase: SupabaseClient,
  tenantId: string,
  timeZone: string,
  input: CreateBookingInput,
): Promise<CalendarBooking> {
  const serviceId = input.serviceId.trim();
  const customerId = input.customerId.trim();
  if (!serviceId) {
    throw new BookingsApiError("Choose a service.");
  }
  if (!customerId) {
    throw new BookingsApiError("Choose a client.");
  }

  const { data: serviceRow, error: serviceError } = await supabase
    .from("services")
    .select("id, name, duration_minutes")
    .eq("tenant_id", tenantId)
    .eq("id", serviceId)
    .eq("is_active", true)
    .maybeSingle();

  if (serviceError) {
    throw new BookingsApiError(serviceError.message);
  }
  if (!serviceRow) {
    throw new BookingsApiError("Selected service is not available.");
  }

  const service = serviceRow as {
    id: string;
    name: string | null;
    duration_minutes: number;
  };
  const durationMinutes =
    input.durationMinutes && input.durationMinutes > 0
      ? input.durationMinutes
      : service.duration_minutes > 0
        ? service.duration_minutes
        : 30;

  const staff = await resolveBookingStaffId(
    supabase,
    tenantId,
    input.staffId,
  );

  const startIso = localDateTimeToUtcIso(
    input.dateKey,
    input.startMin,
    timeZone,
  );
  const endIso = new Date(
    new Date(startIso).getTime() + durationMinutes * 60_000,
  ).toISOString();

  const { data, error } = await supabase
    .from("bookings")
    .insert({
      tenant_id: tenantId,
      service_id: service.id,
      staff_id: staff.id,
      customer_id: customerId,
      start_time: startIso,
      end_time: endIso,
      status: "confirmed",
    })
    .select(
      `
      id,
      customer_id,
      start_time,
      end_time,
      status,
      customers ( name ),
      services ( name, duration_minutes, category, tone )
    `,
    )
    .single();

  if (error) {
    throwBookingWriteError(error);
  }

  const mapped = mapBooking(data as BookingRow, timeZone);
  if (!mapped) {
    throw new BookingsApiError("Booking was created but could not be displayed.");
  }
  return mapped;
}

export type UpdateBookingTimeInput = {
  bookingId: string;
  dateKey: string;
  startMin: number;
  durationMinutes: number;
};

/** Move a booking to a new local date/time, keeping the given duration. */
export async function updateBookingTime(
  supabase: SupabaseClient,
  tenantId: string,
  timeZone: string,
  input: UpdateBookingTimeInput,
): Promise<CalendarBooking> {
  const bookingId = input.bookingId.trim();
  if (!bookingId) {
    throw new BookingsApiError("Missing booking.");
  }
  if (
    !Number.isFinite(input.durationMinutes) ||
    input.durationMinutes <= 0 ||
    !Number.isInteger(input.durationMinutes)
  ) {
    throw new BookingsApiError("Invalid booking duration.");
  }

  const startIso = localDateTimeToUtcIso(
    input.dateKey,
    input.startMin,
    timeZone,
  );
  const endIso = new Date(
    new Date(startIso).getTime() + input.durationMinutes * 60_000,
  ).toISOString();

  const { data, error } = await supabase
    .from("bookings")
    .update({
      start_time: startIso,
      end_time: endIso,
    })
    .eq("tenant_id", tenantId)
    .eq("id", bookingId)
    .select(
      `
      id,
      customer_id,
      start_time,
      end_time,
      status,
      customers ( name ),
      services ( name, duration_minutes, category, tone )
    `,
    )
    .single();

  if (error) {
    throwBookingWriteError(error);
  }

  const mapped = mapBooking(data as BookingRow, timeZone);
  if (!mapped) {
    throw new BookingsApiError("Booking was updated but could not be displayed.");
  }
  return mapped;
}

/** Upcoming held bookings awaiting salon approval (auto-confirm off). */
export async function listHeldBookings(
  supabase: SupabaseClient,
  tenantId: string,
  timeZone: string,
  fromIso: string,
  limit = 40,
): Promise<CalendarBooking[]> {
  const { data, error } = await supabase
    .from("bookings")
    .select(
      `
      id,
      customer_id,
      start_time,
      end_time,
      status,
      customers ( name ),
      services ( name, duration_minutes, category, tone )
    `,
    )
    .eq("tenant_id", tenantId)
    .eq("status", "held")
    .gte("start_time", fromIso)
    .order("start_time", { ascending: true })
    .limit(limit);

  if (error) {
    throw new BookingsApiError(error.message);
  }

  const bookings: CalendarBooking[] = [];
  for (const row of (data as BookingRow[] | null) ?? []) {
    const mapped = mapBooking(row, timeZone);
    if (mapped) {
      bookings.push(mapped);
    }
  }
  return bookings;
}

/** Confirm a held booking (manual approval when auto-confirm is off). */
export async function confirmHeldBooking(
  supabase: SupabaseClient,
  tenantId: string,
  timeZone: string,
  bookingId: string,
): Promise<CalendarBooking> {
  const id = bookingId.trim();
  if (!id) {
    throw new BookingsApiError("Missing booking.");
  }

  const { data, error } = await supabase
    .from("bookings")
    .update({ status: "confirmed" })
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .eq("status", "held")
    .select(
      `
      id,
      customer_id,
      start_time,
      end_time,
      status,
      customers ( name ),
      services ( name, duration_minutes, category, tone )
    `,
    )
    .maybeSingle();

  if (error) {
    throwBookingWriteError(error);
  }
  if (!data) {
    throw new BookingsApiError("Pending booking not found or already resolved.");
  }

  const mapped = mapBooking(data as BookingRow, timeZone);
  if (!mapped) {
    throw new BookingsApiError("Booking was confirmed but could not be displayed.");
  }
  return mapped;
}
