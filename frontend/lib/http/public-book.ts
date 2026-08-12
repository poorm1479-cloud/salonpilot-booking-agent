/** FastAPI public booking page / slots / chat (unauthenticated). */
import { cache } from "react";

import { getApiBaseUrl } from "./api-base";

const API_BASE = getApiBaseUrl();

export type PublicService = {
  id: string;
  name: string;
  duration_minutes: number;
  price_min: number | null;
  price_max: number | null;
  price_unit: string | null;
  category?: string;
  tone?: string | null;
  image_url?: string | null;
  requires_consultation: boolean;
};

export type PublicBookPage = {
  slug: string;
  name: string;
  address: string | null;
  timezone: string;
  business_hours: Record<string, unknown> | null;
  amenities: string[];
  services: PublicService[];
  ai_assistant_enabled: boolean;
};

export type PublicSlot = {
  date: string;
  time: string;
  staff_id: string;
  staff_name: string;
  available: boolean;
};

export type PublicCreateBookingInput = {
  service_id: string;
  date: string;
  time: string;
  customer_name: string;
  customer_phone: string;
  staff_id?: string | null;
  customer_email?: string | null;
  notes?: string | null;
};

export type PublicCreateBookingResult = {
  booking_id: string;
  status: string;
  service_name: string;
  date: string;
  time: string;
  staff_name: string;
  customer_name: string;
};

export type PublicChatSessionResult = {
  session_id: string;
};

export type PublicChatTurnResult = {
  session_id: string;
  user_text: string;
  assistant_text: string;
};

export class PublicBookApiError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "PublicBookApiError";
    this.status = status;
  }
}

function formatApiDetail(detail: unknown): string {
  if (typeof detail === "string") {
    return detail;
  }
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        if (typeof item === "object" && item !== null && "msg" in item) {
          return String((item as { msg: unknown }).msg);
        }
        return JSON.stringify(item);
      })
      .join("; ");
  }
  if (detail !== null && typeof detail === "object") {
    return JSON.stringify(detail);
  }
  return "Request failed";
}

async function parseErrorResponse(response: Response): Promise<string> {
  let message = `API error (${response.status})`;
  try {
    const payload = (await response.json()) as { detail?: unknown };
    if (payload.detail !== undefined) {
      message = formatApiDetail(payload.detail);
    }
  } catch {
    message = `API error (${response.status} ${response.statusText})`;
  }
  return message;
}

export const fetchPublicBookPage = cache(async function fetchPublicBookPage(
  slug: string,
  signal?: AbortSignal,
): Promise<PublicBookPage> {
  let response: Response;
  try {
    response = await fetch(
      `${API_BASE}/public/book/${encodeURIComponent(slug)}`,
      { signal, cache: "no-store" },
    );
  } catch {
    throw new PublicBookApiError(
      "Network error: could not reach the booking server",
    );
  }

  if (!response.ok) {
    throw new PublicBookApiError(
      await parseErrorResponse(response),
      response.status,
    );
  }

  return (await response.json()) as PublicBookPage;
});

export async function fetchPublicSlots(
  slug: string,
  serviceId: string,
  date: string,
  signal?: AbortSignal,
): Promise<PublicSlot[]> {
  const params = new URLSearchParams({
    service_id: serviceId,
    date,
  });
  let response: Response;
  try {
    response = await fetch(
      `${API_BASE}/public/book/${encodeURIComponent(slug)}/slots?${params}`,
      { signal, cache: "no-store" },
    );
  } catch {
    throw new PublicBookApiError(
      "Network error: could not reach the booking server",
    );
  }

  if (!response.ok) {
    throw new PublicBookApiError(
      await parseErrorResponse(response),
      response.status,
    );
  }

  const payload = (await response.json()) as { slots: PublicSlot[] };
  return payload.slots.map((slot) => ({
    ...slot,
    available: slot.available !== false,
  }));
}

export async function createPublicBooking(
  slug: string,
  input: PublicCreateBookingInput,
): Promise<PublicCreateBookingResult> {
  let response: Response;
  try {
    response = await fetch(
      `${API_BASE}/public/book/${encodeURIComponent(slug)}/bookings`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
    );
  } catch {
    throw new PublicBookApiError(
      "Network error: could not reach the booking server",
    );
  }

  if (!response.ok) {
    throw new PublicBookApiError(
      await parseErrorResponse(response),
      response.status,
    );
  }

  return (await response.json()) as PublicCreateBookingResult;
}

export async function createPublicChatSession(
  slug: string,
  signal?: AbortSignal,
): Promise<PublicChatSessionResult> {
  let response: Response;
  try {
    response = await fetch(
      `${API_BASE}/public/book/${encodeURIComponent(slug)}/chat/sessions`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal,
        cache: "no-store",
      },
    );
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === "AbortError")) {
      throw err instanceof Error ? err : new DOMException("Aborted", "AbortError");
    }
    throw new PublicBookApiError(
      "Network error: could not reach the booking server",
    );
  }

  if (!response.ok) {
    throw new PublicBookApiError(
      await parseErrorResponse(response),
      response.status,
    );
  }

  return (await response.json()) as PublicChatSessionResult;
}

export async function sendPublicChatTurn(
  slug: string,
  sessionId: string,
  text: string,
): Promise<PublicChatTurnResult> {
  let response: Response;
  try {
    response = await fetch(
      `${API_BASE}/public/book/${encodeURIComponent(slug)}/chat/turns`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          text,
        }),
      },
    );
  } catch {
    throw new PublicBookApiError(
      "Network error: could not reach the booking server",
    );
  }

  if (!response.ok) {
    throw new PublicBookApiError(
      await parseErrorResponse(response),
      response.status,
    );
  }

  return (await response.json()) as PublicChatTurnResult;
}

export function formatServicePrice(service: PublicService): string | null {
  const min = service.price_min;
  const max = service.price_max;
  if (min == null && max == null) {
    return null;
  }
  const unit =
    service.price_unit && service.price_unit !== "flat"
      ? ` ${service.price_unit}`
      : "";
  if (min != null && max != null && min !== max) {
    return `$${min}–$${max}${unit}`;
  }
  const value = min ?? max;
  return value == null ? null : `$${value}${unit}`;
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) {
    return `${minutes}min`;
  }
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  if (rem === 0) {
    return `${hours}h`;
  }
  return `${hours}h ${rem}min`;
}

/** Short location line for the book header (e.g. "Los Angeles, CA"). */
export function formatBookLocation(
  address: string | null | undefined,
): string | null {
  if (!address?.trim()) {
    return null;
  }
  const parts = address
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length >= 3) {
    const city = parts[parts.length - 2]!;
    const region = parts[parts.length - 1]!.split(/\s+/)[0] ?? "";
    return region ? `${city}, ${region}` : city;
  }
  if (parts.length === 2) {
    const region = parts[1]!.split(/\s+/)[0] ?? parts[1]!;
    return `${parts[0]}, ${region}`;
  }
  return parts[0] ?? null;
}

export function formatSlotLabel(time: string): string {
  const [hRaw, mRaw] = time.split(":");
  const hour = Number(hRaw);
  const minute = Number(mRaw);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    return time;
  }
  const period = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, "0")} ${period}`;
}
