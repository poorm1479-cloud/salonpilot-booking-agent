/**
 * FastAPI tenant/onboarding HTTP client.
 * Settings services/hours: read+write here (RPC + catalog cache invalidate).
 */
import type {
  EnrichProgressEvent,
  OnboardingEnrichmentResult,
  PlaceSearchResult,
} from "@shared/onboarding";
import type {
  BusinessHoursPayload,
  BulkReplaceServicesResponse,
  GetBusinessHoursResponse,
  ListTenantServicesResponse,
  ServiceCreate,
  UpdateBusinessHoursResponse,
} from "@shared/services";
import { getApiBaseUrl } from "./api-base";

export type {
  EnrichProgressEvent,
  EnrichStage,
  OnboardingEnrichmentResult,
  PlaceSearchResult,
  PlacesDetailsPayload,
  SalonProfile,
  SalonService,
  ServiceCatalog,
  ServiceCatalogItem,
} from "@shared/onboarding";
export type {
  BusinessHoursDay,
  BusinessHoursPayload,
  ServiceCreate,
} from "@shared/services";

const API_BASE = getApiBaseUrl();

export type CreateTenantResponse = {
  tenant_id: string;
  name: string;
  address: string;
  timezone: string;
  staff_id: string;
  timezone_source?: "zip_resolved" | "user_override" | null;
};

export type CreateTenantInput = {
  accessToken: string;
  placeId?: string | null;
  salonName?: string | null;
  address?: string | null;
  zipCode?: string | null;
  confirmedTimezone?: string | null;
  lat?: number | null;
  lng?: number | null;
  googlePlaceId?: string | null;
};

export class SignupApiError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "SignupApiError";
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

export async function searchPlaces(
  query: string,
  signal: AbortSignal | undefined,
  accessToken: string,
): Promise<PlaceSearchResult[]> {
  const params = new URLSearchParams({ query: query.trim() });
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
  };
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/tenants/search-places?${params}`, {
      headers,
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new SignupApiError(
      `Network error: could not reach the backend at ${API_BASE}`,
    );
  }
  if (!response.ok) {
    throw new SignupApiError(await parseErrorResponse(response), response.status);
  }
  const body = (await response.json()) as { results: PlaceSearchResult[] };
  return body.results;
}

function parseSseChunk(buffer: string): {
  events: EnrichProgressEvent[];
  rest: string;
} {
  const parts = buffer.split("\n\n");
  const rest = parts.pop() ?? "";
  const events: EnrichProgressEvent[] = [];

  for (const part of parts) {
    const lines = part.split("\n");
    let dataLine = "";
    for (const line of lines) {
      if (line.startsWith("data:")) {
        dataLine += line.slice(5).trim();
      }
    }
    if (!dataLine) {
      continue;
    }
    try {
      events.push(JSON.parse(dataLine) as EnrichProgressEvent);
    } catch {
      // Ignore malformed chunks; the stream may still recover.
    }
  }

  return { events, rest };
}

export async function enrichOnboardingStream(
  input: {
    placeId?: string | null;
    serpResult: PlaceSearchResult;
    accessToken: string;
  },
  onEvent: (event: EnrichProgressEvent) => void,
  signal?: AbortSignal,
): Promise<OnboardingEnrichmentResult | null> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
    Authorization: `Bearer ${input.accessToken}`,
  };
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/tenants/enrich-onboarding`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        place_id: input.placeId ?? input.serpResult.google_place_id ?? null,
        serp_result: input.serpResult,
      }),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new SignupApiError(
      `Network error: could not reach the backend at ${API_BASE}`,
    );
  }

  if (!response.ok) {
    throw new SignupApiError(await parseErrorResponse(response), response.status);
  }
  if (!response.body) {
    throw new SignupApiError("Enrichment stream returned an empty body");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: OnboardingEnrichmentResult | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    const parsed = parseSseChunk(buffer);
    buffer = parsed.rest;
    for (const event of parsed.events) {
      onEvent(event);
      if (event.type === "result") {
        result = event.data;
      }
    }
  }

  if (buffer.trim()) {
    const parsed = parseSseChunk(`${buffer}\n\n`);
    for (const event of parsed.events) {
      onEvent(event);
      if (event.type === "result") {
        result = event.data;
      }
    }
  }

  return result;
}

export async function resolveTimezoneFromZip(
  zipCode: string,
  country = "US",
): Promise<string> {
  const params = new URLSearchParams({
    zip_code: zipCode.trim(),
    country,
  });
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/tenants/resolve-timezone?${params}`);
  } catch {
    throw new SignupApiError(
      `Network error: could not reach the backend at ${API_BASE}`,
    );
  }
  if (!response.ok) {
    throw new SignupApiError(await parseErrorResponse(response), response.status);
  }
  const body = (await response.json()) as { timezone: string };
  return body.timezone;
}

export async function fetchIanaTimezones(): Promise<string[]> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/tenants/iana-timezones`);
  } catch {
    throw new SignupApiError(
      `Network error: could not reach the backend at ${API_BASE}`,
    );
  }
  if (!response.ok) {
    throw new SignupApiError(await parseErrorResponse(response), response.status);
  }
  const body = (await response.json()) as { timezones: string[] };
  return body.timezones;
}

export async function createTenant(
  input: CreateTenantInput,
): Promise<CreateTenantResponse> {
  const body: Record<string, string | number> = {};
  if (input.placeId) {
    body.place_id = input.placeId;
  }
  if (input.salonName?.trim()) {
    body.salon_name = input.salonName.trim();
  }
  if (input.address?.trim()) {
    body.address = input.address.trim();
  }
  if (input.zipCode?.trim()) {
    body.zip_code = input.zipCode.trim();
  }
  if (input.confirmedTimezone?.trim()) {
    body.confirmed_timezone = input.confirmedTimezone.trim();
  }
  if (input.lat != null) {
    body.lat = input.lat;
  }
  if (input.lng != null) {
    body.lng = input.lng;
  }
  if (input.googlePlaceId?.trim()) {
    body.google_place_id = input.googlePlaceId.trim();
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}/tenants`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${input.accessToken}`,
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new SignupApiError(
      `Network error: could not reach the backend at ${API_BASE}`,
    );
  }

  if (!response.ok) {
    throw new SignupApiError(await parseErrorResponse(response), response.status);
  }

  return (await response.json()) as CreateTenantResponse;
}

export type TenantDetails = {
  tenant_id: string;
  name: string;
  twilio_phone_number: string | null;
  public_slug?: string | null;
};

export type TenantBookLink = {
  tenant_id: string;
  name: string;
  public_slug: string;
  book_path: string;
};

export async function getTenant(
  tenantId: string,
  accessToken: string,
): Promise<TenantDetails> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/tenants/${tenantId}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new SignupApiError(
      `Network error: could not reach the backend at ${API_BASE}`,
    );
  }

  if (!response.ok) {
    throw new SignupApiError(await parseErrorResponse(response), response.status);
  }

  return (await response.json()) as TenantDetails;
}

export async function retryPhoneProvisioning(
  tenantId: string,
  accessToken: string,
): Promise<TenantDetails> {
  let response: Response;
  try {
    response = await fetch(
      `${API_BASE}/tenants/${tenantId}/provision-phone-number`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    );
  } catch {
    throw new SignupApiError(
      `Network error: could not reach the backend at ${API_BASE}`,
    );
  }

  if (!response.ok) {
    throw new SignupApiError(await parseErrorResponse(response), response.status);
  }

  return (await response.json()) as TenantDetails;
}

export async function updateBusinessHours(
  tenantId: string,
  accessToken: string,
  businessHours: BusinessHoursPayload,
): Promise<UpdateBusinessHoursResponse> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/tenants/${tenantId}/business-hours`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ business_hours: businessHours }),
    });
  } catch {
    throw new SignupApiError(
      `Network error: could not reach the backend at ${API_BASE}`,
    );
  }

  if (!response.ok) {
    throw new SignupApiError(await parseErrorResponse(response), response.status);
  }

  return (await response.json()) as UpdateBusinessHoursResponse;
}

export async function getBusinessHours(
  tenantId: string,
  accessToken: string,
): Promise<GetBusinessHoursResponse> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/tenants/${tenantId}/business-hours`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new SignupApiError(
      `Network error: could not reach the backend at ${API_BASE}`,
    );
  }

  if (!response.ok) {
    throw new SignupApiError(await parseErrorResponse(response), response.status);
  }

  return (await response.json()) as GetBusinessHoursResponse;
}

export async function listTenantServices(
  tenantId: string,
  accessToken: string,
): Promise<ListTenantServicesResponse> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/tenants/${tenantId}/services`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new SignupApiError(
      `Network error: could not reach the backend at ${API_BASE}`,
    );
  }

  if (!response.ok) {
    throw new SignupApiError(await parseErrorResponse(response), response.status);
  }

  return (await response.json()) as ListTenantServicesResponse;
}

export async function bulkReplaceServices(
  tenantId: string,
  accessToken: string,
  services: ServiceCreate[],
  amenities: string[] = [],
): Promise<BulkReplaceServicesResponse> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/tenants/${tenantId}/services/bulk`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ services, amenities }),
    });
  } catch {
    throw new SignupApiError(
      `Network error: could not reach the backend at ${API_BASE}`,
    );
  }

  if (!response.ok) {
    throw new SignupApiError(await parseErrorResponse(response), response.status);
  }

  return (await response.json()) as BulkReplaceServicesResponse;
}

export async function getTenantBookLink(
  tenantId: string,
  accessToken: string,
): Promise<TenantBookLink> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/tenants/${tenantId}/book-link`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new SignupApiError(
      `Network error: could not reach the backend at ${API_BASE}`,
    );
  }

  if (!response.ok) {
    throw new SignupApiError(await parseErrorResponse(response), response.status);
  }

  return (await response.json()) as TenantBookLink;
}

export async function updateTenantPublicSlug(
  tenantId: string,
  accessToken: string,
  publicSlug: string,
): Promise<{ tenant_id: string; public_slug: string }> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/tenants/${tenantId}/public-slug`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ public_slug: publicSlug }),
    });
  } catch {
    throw new SignupApiError(
      `Network error: could not reach the backend at ${API_BASE}`,
    );
  }

  if (!response.ok) {
    throw new SignupApiError(await parseErrorResponse(response), response.status);
  }

  return (await response.json()) as { tenant_id: string; public_slug: string };
}
