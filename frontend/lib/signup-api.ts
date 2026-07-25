const API_BASE = "http://127.0.0.1:8000";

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
  const body: Record<string, string> = {};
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
