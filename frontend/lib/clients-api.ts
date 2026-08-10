import type { SupabaseClient } from "@supabase/supabase-js";

export type ClientAvatarTone =
  | "purple"
  | "green"
  | "blue"
  | "orange"
  | "pink"
  | "teal";

export type BookingTone = "green" | "blue" | "orange" | "purple";

export type ClientVisit = {
  id: string;
  serviceName: string;
  whenLabel: string;
  durationLabel: string;
  tone: BookingTone;
  startIso: string;
};

export type SalonClient = {
  id: string;
  name: string;
  phone: string;
  memo: string;
  initials: string;
  visits: number;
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
  memo?: string;
};

const AVATAR_TONES: ClientAvatarTone[] = [
  "purple",
  "green",
  "blue",
  "orange",
  "pink",
  "teal",
];

const BOOKING_TONES: BookingTone[] = ["green", "blue", "orange", "purple"];

const RECENT_VISIT_LIMIT = 5;

type CustomerRow = {
  id: string;
  name: string | null;
  phone: string;
  memo: string | null;
  created_at: string;
};

type ServiceEmbed = {
  name: string | null;
  duration_minutes: number | null;
};

type BookingRow = {
  id: string;
  customer_id: string | null;
  start_time: string;
  end_time: string;
  status: string;
  services: ServiceEmbed | ServiceEmbed[] | null;
};

const CUSTOMER_SELECT = "id, name, phone, memo, created_at";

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
  return {
    id: booking.id,
    serviceName,
    whenLabel: formatWhenLabel(booking.start_time),
    durationLabel: formatDuration(service?.duration_minutes),
    tone: BOOKING_TONES[hashToneIndex(serviceName, BOOKING_TONES.length)]!,
    startIso: booking.start_time,
  };
}

function normalizePhone(phone: string): string {
  return phone.trim();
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

  return {
    id: row.id,
    name,
    phone,
    memo: row.memo?.trim() ?? "",
    initials: initialsFromName(name),
    visits: pastConfirmed.length,
    noShows: 0,
    lastService,
    lastVisitDate: last ? formatVisitDate(last.start_time) : "",
    lastVisitIso: last?.start_time ?? "",
    clientSince: formatClientSince(row.created_at),
    avatarTone:
      AVATAR_TONES[hashToneIndex(row.id, AVATAR_TONES.length)] ?? "purple",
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
    .select(
      `
      id,
      customer_id,
      start_time,
      end_time,
      status,
      services (
        name,
        duration_minutes
      )
    `,
    )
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
      .select(
        `
        id,
        customer_id,
        start_time,
        end_time,
        status,
        services (
          name,
          duration_minutes
        )
      `,
      )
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
  const name = input.name.trim();
  const phone = normalizePhone(input.phone);
  const memo = input.memo?.trim() ?? "";
  assertNamePhone(name, phone);

  const { data, error } = await supabase
    .from("customers")
    .insert({
      tenant_id: tenantId,
      name,
      phone,
      memo: memo || null,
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
  const name = input.name.trim();
  const phone = normalizePhone(input.phone);
  const memo = input.memo?.trim() ?? "";
  assertNamePhone(name, phone);

  const { data, error } = await supabase
    .from("customers")
    .update({
      name,
      phone,
      memo: memo || null,
    })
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
