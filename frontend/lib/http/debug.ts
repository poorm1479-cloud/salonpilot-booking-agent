/** FastAPI debug session/turn HTTP client (web debug UI only). */
import type { TurnResult } from "@shared/turn";
import { getApiBaseUrl } from "./api-base";

const API_BASE = getApiBaseUrl();
const DEBUG_TURN_URL = `${API_BASE}/debug/turn`;
const CREATE_SESSION_URL = `${API_BASE}/sessions`;

export type CreateSessionResponse = {
  session_id: string;
  stage: string;
};

export type SendDebugTurnInput = {
  session_id: string;
  text: string;
};

export class DebugApiError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "DebugApiError";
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

export async function createSession(
  tenantId: string,
  accessToken: string,
): Promise<CreateSessionResponse> {
  let response: Response;
  try {
    response = await fetch(CREATE_SESSION_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ tenant_id: tenantId }),
    });
  } catch {
    throw new DebugApiError(
      `Network error: could not reach the backend at ${API_BASE}`,
    );
  }

  if (!response.ok) {
    let message = `API error (${response.status})`;
    try {
      const body = (await response.json()) as { detail?: unknown };
      if (body.detail !== undefined) {
        message = formatApiDetail(body.detail);
      }
    } catch {
      message = `API error (${response.status} ${response.statusText})`;
    }
    throw new DebugApiError(message, response.status);
  }

  return (await response.json()) as CreateSessionResponse;
}

export async function sendDebugTurn(
  input: SendDebugTurnInput,
  accessToken: string,
): Promise<TurnResult> {
  let response: Response;
  try {
    response = await fetch(DEBUG_TURN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        session_id: input.session_id,
        text: input.text,
      }),
    });
  } catch {
    throw new DebugApiError(
      `Network error: could not reach the backend at ${API_BASE}`,
    );
  }

  if (!response.ok) {
    let message = `API error (${response.status})`;
    try {
      const body = (await response.json()) as { detail?: unknown };
      if (body.detail !== undefined) {
        message = formatApiDetail(body.detail);
      }
    } catch {
      message = `API error (${response.status} ${response.statusText})`;
    }
    throw new DebugApiError(message, response.status);
  }

  return (await response.json()) as TurnResult;
}
