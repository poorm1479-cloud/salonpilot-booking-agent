/** Direct Supabase access for dashboard customers/clients (RLS). Not an HTTP API. */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { BookingTone } from "@/lib/supabase/bookings";
import { BOOKING_TONES, resolveBookingTone } from "@/lib/supabase/bookings";

export type { BookingTone } from "@/lib/supabase/bookings";

export type ClientAvatarTone = BookingTone;

export type ClientTag = "vip" | "new";

export type ClientNameTag = "vip" | "new" | "inactive";

export const CLIENT_STATUS_OPTIONS: ReadonlyArray<{
  id: ClientTag;
  label: string;
}> = [
  { id: "vip", label: "VIP" },
  { id: "new", label: "NEW" },
];

/** Pick one stored manual tag when legacy rows contain several. */
export function primaryClientTag(tags: ClientTag[]): ClientTag | null {
  if (tags.includes("vip")) {
    return "vip";
  }
  if (tags.includes("new")) {
    return "new";
  }
  return null;
}

export function tagsFromPrimaryStatus(tag: ClientTag | null): ClientTag[] {
  return tag ? [tag] : [];
}

export type ClientVisit = {
  id: string;
  serviceName: string;
  whenLabel: string;
  durationLabel: string;
  priceLabel: string;
  price: number;
  tone: BookingTone;
  startIso: string;
};

export type SalonClient = {
  id: string;
  name: string;
  phone: string;
  email: string;
  birthday: string;
  tags: ClientTag[];
  preferences: string[];
  memo: string;
  initials: string;
  visits: number;
  totalRevenue: number;
  noShows: number;
  lastService: string;
  lastVisitDate: string;
  lastVisitIso: string;
  clientSince: string;
  avatarTone: ClientAvatarTone;
  recentVisits: ClientVisit[];
  createdAtIso: string;
};

export type ClientFormInput = {
  name: string;
  phone: string;
  email?: string;
  birthday?: string;
  tags?: ClientTag[];
  preferences?: string[];
  memo?: string;
};

/** Lightweight row for pickers (no visit history). */
export type ClientOption = {
  id: string;
  name: string;
  phone: string;
};

const ALLOWED_TAGS = new Set<ClientTag>(["vip", "new"]);

const RECENT_VISIT_LIMIT = 8;
const INACTIVE_AFTER_DAYS = 30;

type CustomerRow = {
  id: string;
  name: string | null;
  phone: string;
  email: string | null;
  birthday: string | null;
  tags: string[] | null;
  preferences: string[] | null;
  memo: string | null;
  created_at: string;
};

type ServiceEmbed = {
  name: string | null;
  duration_minutes: number | null;
  category?: string | null;
  tone?: string | null;
  price: number | string | null;
  price_min: number | string | null;
};

type BookingRow = {
  id: string;
  customer_id: string | null;
  start_time: string;
  end_time: string;
  status: string;
  services: ServiceEmbed | ServiceEmbed[] | null;
};

const CUSTOMER_SELECT =
  "id, name, phone, email, birthday, tags, preferences, memo, created_at";

const BOOKING_SELECT = `
  id,
  customer_id,
  start_time,
  end_time,
  status,
  services (
    name,
    duration_minutes,
    category,
    tone,
    price,
    price_min
  )
`;

export class ClientsApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClientsApiError";
  }
}

function hashToneIndex(value: string, modulo: number): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash % modulo;
}

function initialsFromName(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0]!}${parts[1]![0]!}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "CL";
}

function formatClientSince(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
  }).format(date);
}

function formatVisitDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(date);
}

function formatWhenLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  const day = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
  const time = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
  return `${day} · ${time}`;
}

function formatDuration(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) {
    return "—";
  }
  if (minutes < 60) {
    return `${minutes}m`;
  }
  if (minutes % 60 === 0) {
    return `${minutes / 60}h`;
  }
  if (minutes % 30 === 0) {
    return `${minutes / 60}h`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours}h ${rest}m`;
}

function toNumber(value: number | string | null | undefined): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function servicePrice(service: ServiceEmbed | null): number {
  if (!service) {
    return 0;
  }
  const min = toNumber(service.price_min);
  if (min > 0) {
    return min;
  }
  return toNumber(service.price);
}

export function formatMoney(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount);
}

function unwrapService(
  services: ServiceEmbed | ServiceEmbed[] | null,
): ServiceEmbed | null {
  if (!services) {
    return null;
  }
  return Array.isArray(services) ? (services[0] ?? null) : services;
}

function mapVisit(booking: BookingRow): ClientVisit {
  const service = unwrapService(booking.services);
  const serviceName = service?.name?.trim() || "Appointment";
  const price = servicePrice(service);
  return {
    id: booking.id,
    serviceName,
    whenLabel: formatWhenLabel(booking.start_time),
    durationLabel: formatDuration(service?.duration_minutes),
    priceLabel: price > 0 ? formatMoney(price) : "—",
    price,
    tone: resolveBookingTone({
      tone: service?.tone,
      category: service?.category,
      serviceName,
    }),
    startIso: booking.start_time,
  };
}

function normalizePhone(phone: string): string {
  return phone.trim();
}

function normalizeEmail(email: string | undefined): string {
  const value = email?.trim() ?? "";
  if (!value) {
    return "";
  }
  const normalized = value.toLowerCase();
  if (!isOptionalEmailValid(normalized)) {
    throw new ClientsApiError("Enter a valid email address.");
  }
  return normalized;
}

/** Empty is allowed; non-empty must look like an email address. */
export function isOptionalEmailValid(email: string): boolean {
  const value = email.trim();
  if (!value) {
    return true;
  }
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.toLowerCase());
}

function normalizeBirthday(birthday: string | undefined): string {
  const value = birthday?.trim() ?? "";
  if (!value) {
    return "";
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ClientsApiError("Enter a valid birthday.");
  }
  return value;
}

function normalizeTags(tags: ClientTag[] | undefined): ClientTag[] {
  if (!tags?.length) {
    return [];
  }
  const valid = tags.filter((tag) => ALLOWED_TAGS.has(tag));
  return tagsFromPrimaryStatus(primaryClientTag(valid));
}

function normalizePreferences(preferences: string[] | undefined): string[] {
  if (!preferences?.length) {
    return [];
  }
  return preferences.map((item) => item.trim()).filter(Boolean);
}

function parseTags(raw: string[] | null | undefined): ClientTag[] {
  if (!raw?.length) {
    return [];
  }
  const valid = raw.filter((tag): tag is ClientTag => ALLOWED_TAGS.has(tag as ClientTag));
  return normalizeTags(valid);
}

function assertNamePhone(name: string, phone: string): void {
  if (!name) {
    throw new ClientsApiError("Name is required.");
  }
  if (!phone) {
    throw new ClientsApiError("Phone is required.");
  }
  const nationalDigits = phone.replace(/\D/g, "").replace(/^1/, "");
  if (nationalDigits.length < 10) {
    throw new ClientsApiError("Enter a valid phone number.");
  }
}

function throwWriteError(error: { code?: string; message: string }): never {
  if (error.code === "23505") {
    throw new ClientsApiError("A client with this phone already exists.");
  }
  if (error.code === "42501" || /row-level security/i.test(error.message)) {
    throw new ClientsApiError(
      "You don't have access to update clients for this salon. Refresh the page or sign in again.",
    );
  }
  if (/column .* does not exist/i.test(error.message)) {
    throw new ClientsApiError(
      "Database is missing the latest client fields. Apply pending Supabase migrations.",
    );
  }
  throw new ClientsApiError(error.message);
}

function startOfLocalDay(date = new Date()): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function daysSinceIso(iso: string, now = new Date()): number | null {
  if (!iso) {
    return null;
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const start = startOfLocalDay(date);
  const today = startOfLocalDay(now);
  return Math.floor((today.getTime() - start.getTime()) / 86_400_000);
}

export function formatRelativeDayLabel(
  iso: string,
  now = new Date(),
): string {
  const days = daysSinceIso(iso, now);
  if (days === null) {
    return "—";
  }
  if (days === 0) {
    return "Today";
  }
  if (days === 1) {
    return "Yesterday";
  }
  if (days < 7) {
    return `${days}d ago`;
  }
  if (days < 30) {
    return `${Math.floor(days / 7)}w ago`;
  }
  return `${Math.floor(days / 30)}mo ago`;
}

export function isBirthdaySoon(
  birthday: string,
  now = new Date(),
  withinDays = 7,
): boolean {
  if (!birthday) {
    return false;
  }
  const parts = birthday.split("-").map(Number);
  const month = parts[1];
  const day = parts[2];
  if (!month || !day) {
    return false;
  }
  const today = startOfLocalDay(now);
  let next = new Date(today.getFullYear(), month - 1, day);
  if (next.getTime() < today.getTime()) {
    next = new Date(today.getFullYear() + 1, month - 1, day);
  }
  const diff = Math.floor((next.getTime() - today.getTime()) / 86_400_000);
  return diff >= 0 && diff <= withinDays;
}

export function getClientDisplayTags(
  client: Pick<SalonClient, "tags" | "lastVisitIso" | "createdAtIso">,
  now = new Date(),
): Array<ClientTag | "inactive"> {
  const tags: Array<ClientTag | "inactive"> = [...client.tags];
  const activityIso = client.lastVisitIso || client.createdAtIso;
  const days = daysSinceIso(activityIso, now);
  if (days !== null && days > INACTIVE_AFTER_DAYS && !tags.includes("inactive")) {
    tags.push("inactive");
  }
  return tags;
}

/** Status badges shown beside a client name (VIP / NEW / INACTIVE only). */
export function getClientNameTags(
  client: Pick<SalonClient, "tags" | "lastVisitIso" | "createdAtIso">,
  now = new Date(),
): ClientNameTag[] {
  return getClientDisplayTags(client, now).filter(
    (tag): tag is ClientNameTag =>
      tag === "vip" || tag === "new" || tag === "inactive",
  );
}

function mapCustomer(
  row: CustomerRow,
  bookingsByCustomer: Map<string, BookingRow[]>,
): SalonClient {
  const phone = row.phone.trim();
  const name = row.name?.trim() || phone || "Unknown client";
  const pastConfirmed = [...(bookingsByCustomer.get(row.id) ?? [])].sort(
    (a, b) =>
      new Date(b.start_time).getTime() - new Date(a.start_time).getTime(),
  );

  const recentVisits = pastConfirmed.slice(0, RECENT_VISIT_LIMIT).map(mapVisit);
  const last = pastConfirmed[0];
  const lastService = last
    ? unwrapService(last.services)?.name?.trim() || "Appointment"
    : "No visits yet";
  const totalRevenue = pastConfirmed.reduce((sum, booking) => {
    return sum + servicePrice(unwrapService(booking.services));
  }, 0);

  return {
    id: row.id,
    name,
    phone,
    email: row.email?.trim() ?? "",
    birthday: row.birthday?.slice(0, 10) ?? "",
    tags: parseTags(row.tags),
    preferences: (row.preferences ?? []).map((item) => item.trim()).filter(Boolean),
    memo: row.memo?.trim() ?? "",
    initials: initialsFromName(name),
    visits: pastConfirmed.length,
    totalRevenue,
    noShows: 0,
    lastService,
    lastVisitDate: last ? formatVisitDate(last.start_time) : "",
    lastVisitIso: last?.start_time ?? "",
    clientSince: formatClientSince(row.created_at),
    avatarTone:
      BOOKING_TONES[hashToneIndex(row.id, BOOKING_TONES.length)] ?? "accent",
    recentVisits,
    createdAtIso: row.created_at,
  };
}

async function loadClientBookings(
  supabase: SupabaseClient,
  tenantId: string,
  clientId: string,
): Promise<Map<string, BookingRow[]>> {
  const { data, error } = await supabase
    .from("bookings")
    .select(BOOKING_SELECT)
    .eq("tenant_id", tenantId)
    .eq("customer_id", clientId)
    .eq("status", "confirmed")
    .lte("start_time", new Date().toISOString())
    .order("start_time", { ascending: false });

  if (error) {
    throw new ClientsApiError(error.message);
  }

  const map = new Map<string, BookingRow[]>();
  map.set(clientId, (data as BookingRow[] | null) ?? []);
  return map;
}

function writePayload(input: ClientFormInput) {
  const name = input.name.trim();
  const phone = normalizePhone(input.phone);
  const email = normalizeEmail(input.email);
  const birthday = normalizeBirthday(input.birthday);
  const tags = normalizeTags(input.tags);
  const preferences = normalizePreferences(input.preferences);
  const memo = input.memo?.trim() ?? "";
  assertNamePhone(name, phone);
  return {
    name,
    phone,
    email: email || null,
    birthday: birthday || null,
    tags,
    preferences,
    memo: memo || null,
  };
}

export async function listClientOptions(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<ClientOption[]> {
  const { data, error } = await supabase
    .from("customers")
    .select("id, name, phone")
    .eq("tenant_id", tenantId)
    .order("name", { ascending: true });

  if (error) {
    throw new ClientsApiError(error.message);
  }

  return ((data as Pick<CustomerRow, "id" | "name" | "phone">[] | null) ?? []).map(
    (row) => {
      const phone = row.phone.trim();
      return {
        id: row.id,
        name: row.name?.trim() || phone || "Unknown client",
        phone,
      };
    },
  );
}

export async function listClients(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<SalonClient[]> {
  const nowIso = new Date().toISOString();

  const [customersResult, bookingsResult] = await Promise.all([
    supabase
      .from("customers")
      .select(CUSTOMER_SELECT)
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false }),
    supabase
      .from("bookings")
      .select(BOOKING_SELECT)
      .eq("tenant_id", tenantId)
      .eq("status", "confirmed")
      .lte("start_time", nowIso)
      .not("customer_id", "is", null)
      .order("start_time", { ascending: false }),
  ]);

  if (customersResult.error) {
    throw new ClientsApiError(customersResult.error.message);
  }
  if (bookingsResult.error) {
    throw new ClientsApiError(bookingsResult.error.message);
  }

  const bookingsByCustomer = new Map<string, BookingRow[]>();
  for (const booking of (bookingsResult.data as BookingRow[] | null) ?? []) {
    if (!booking.customer_id) {
      continue;
    }
    const list = bookingsByCustomer.get(booking.customer_id);
    if (list) {
      list.push(booking);
    } else {
      bookingsByCustomer.set(booking.customer_id, [booking]);
    }
  }

  return ((customersResult.data as CustomerRow[] | null) ?? []).map((row) =>
    mapCustomer(row, bookingsByCustomer),
  );
}

export async function createClient(
  supabase: SupabaseClient,
  tenantId: string,
  input: ClientFormInput,
): Promise<SalonClient> {
  const payload = writePayload(input);

  const { data, error } = await supabase
    .from("customers")
    .insert({
      tenant_id: tenantId,
      ...payload,
    })
    .select(CUSTOMER_SELECT)
    .single();

  if (error) {
    throwWriteError(error);
  }

  return mapCustomer(data as CustomerRow, new Map());
}

export async function updateClient(
  supabase: SupabaseClient,
  tenantId: string,
  clientId: string,
  input: ClientFormInput,
): Promise<SalonClient> {
  const payload = writePayload(input);

  const { data, error } = await supabase
    .from("customers")
    .update(payload)
    .eq("tenant_id", tenantId)
    .eq("id", clientId)
    .select(CUSTOMER_SELECT)
    .single();

  if (error) {
    throwWriteError(error);
  }

  const bookings = await loadClientBookings(supabase, tenantId, clientId);
  return mapCustomer(data as CustomerRow, bookings);
}

export async function updateClientMemo(
  supabase: SupabaseClient,
  tenantId: string,
  clientId: string,
  memo: string,
): Promise<string> {
  const next = memo.trim();
  const { data, error } = await supabase
    .from("customers")
    .update({ memo: next || null })
    .eq("tenant_id", tenantId)
    .eq("id", clientId)
    .select("memo")
    .single();

  if (error) {
    throwWriteError(error);
  }

  return ((data as { memo: string | null } | null)?.memo ?? "").trim();
}

export async function deleteClient(
  supabase: SupabaseClient,
  tenantId: string,
  clientId: string,
): Promise<void> {
  const { error } = await supabase
    .from("customers")
    .delete()
    .eq("tenant_id", tenantId)
    .eq("id", clientId);

  if (error) {
    throwWriteError(error);
  }
}
