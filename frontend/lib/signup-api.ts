const API_BASE = "http://127.0.0.1:8000";

export type CreateTenantResponse = {
  tenant_id: string;
  name: string;
  address: string;
  timezone: string;
  staff_id: string;
  timezone_source?: "zip_resolved" | "user_override" | null;
};

export type PlaceSearchResult = {
  name: string;
  formatted_address: string;
  lat: number;
  lng: number;
  google_place_id?: string | null;
  website?: string | null;
};

export type SalonService = {
  name: string;
  price_min?: number | null;
  price_max?: number | null;
  duration_min?: number | null;
  category?: string | null;
  service_type?: "core" | "add_on" | "package" | "amenity";
  requires_consultation?: boolean;
  price_unit?:
    | "fixed"
    | "starting_at"
    | "range"
    | "consultation_required"
    | null;
  included_items?: string[] | null;
};

export type SalonProfile = {
  description?: string | null;
  services: SalonService[];
  amenities?: string[];
  specialties: string[];
  business_hours?: Record<string, string> | null;
  social_links?: Record<string, string> | null;
  confidence: "high" | "medium" | "low";
  provider_used?: "groq" | "openai" | null;
};

export type ServiceCatalogItem = {
  category: string;
  name: string;
  price_min?: number | null;
  price_max?: number | null;
  price_unit?:
    | "fixed"
    | "starting_at"
    | "range"
    | "consultation_required"
    | null;
  duration_min?: number | null;
  source_page?: string | null;
  service_type?: "core" | "add_on" | "package" | "amenity";
  requires_consultation?: boolean;
  included_items?: string[] | null;
};

export type ServiceCatalog = {
  items: ServiceCatalogItem[];
  description?: string | null;
  extraction_confidence: "high" | "medium" | "low";
  pages_used: string[];
  warnings: string[];
  provider_used?: "groq" | "openai" | null;
};

export type PlacesDetailsPayload = {
  place_id: string;
  name: string;
  formatted_address: string;
  lat: number;
  lng: number;
  website?: string | null;
  phone?: string | null;
  weekday_text?: string[] | null;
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

export type EnrichProgressEvent =
  | {
      type: "stage";
      stage: EnrichStage;
      status: "started" | "done" | "done_with_warnings" | "skipped" | "failed";
      message: string;
      detail?: string | null;
      current?: number | null;
      total?: number | null;
    }
  | {
      type: "fetch_page";
      url: string;
      index: number;
      total: number;
      status: "fetching" | "ok" | "failed";
      message?: string | null;
    }
  | {
      type: "result";
      data: OnboardingEnrichmentResult;
    }
  | {
      type: "error";
      message: string;
      recoverable: boolean;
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
  signal?: AbortSignal,
  accessToken?: string | null,
): Promise<PlaceSearchResult[]> {
  const params = new URLSearchParams({ query: query.trim() });
  const headers: Record<string, string> = {};
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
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
      "Network error: could not reach the backend at http://127.0.0.1:8000",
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
    accessToken?: string | null;
  },
  onEvent: (event: EnrichProgressEvent) => void,
  signal?: AbortSignal,
): Promise<OnboardingEnrichmentResult | null> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  };
  if (input.accessToken) {
    headers.Authorization = `Bearer ${input.accessToken}`;
  }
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
      "Network error: could not reach the backend at http://127.0.0.1:8000",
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
      "Network error: could not reach the backend at http://127.0.0.1:8000",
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
      "Network error: could not reach the backend at http://127.0.0.1:8000",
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
      "Network error: could not reach the backend at http://127.0.0.1:8000",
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
      "Network error: could not reach the backend at http://127.0.0.1:8000",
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
      "Network error: could not reach the backend at http://127.0.0.1:8000",
    );
  }

  if (!response.ok) {
    throw new SignupApiError(await parseErrorResponse(response), response.status);
  }

  return (await response.json()) as TenantDetails;
}

export type BusinessHoursDay =
  | { open: string; close: string }
  | null;

export type BusinessHoursPayload = Record<string, BusinessHoursDay>;

export type ServiceCreatePayload = {
  name: string;
  duration_minutes: number;
  category?: string;
  price_min?: number | null;
  price_max?: number | null;
  price_unit?:
    | "fixed"
    | "starting_at"
    | "range"
    | "consultation_required"
    | null;
  service_type?: "core" | "add_on" | "package" | "amenity";
  requires_consultation?: boolean;
  included_items?: string[] | null;
  source?: "manual" | "ai_extracted" | "places";
  is_active?: boolean;
};

export async function updateBusinessHours(
  tenantId: string,
  accessToken: string,
  businessHours: BusinessHoursPayload,
): Promise<{ tenant_id: string; onboarding_completed_at: string | null }> {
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
      "Network error: could not reach the backend at http://127.0.0.1:8000",
    );
  }

  if (!response.ok) {
    throw new SignupApiError(await parseErrorResponse(response), response.status);
  }

  return (await response.json()) as {
    tenant_id: string;
    onboarding_completed_at: string | null;
  };
}

export async function bulkReplaceServices(
  tenantId: string,
  accessToken: string,
  services: ServiceCreatePayload[],
  amenities: string[] = [],
): Promise<{ tenant_id: string; onboarding_completed_at: string | null }> {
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
      "Network error: could not reach the backend at http://127.0.0.1:8000",
    );
  }

  if (!response.ok) {
    throw new SignupApiError(await parseErrorResponse(response), response.status);
  }

  return (await response.json()) as {
    tenant_id: string;
    onboarding_completed_at: string | null;
  };
}
