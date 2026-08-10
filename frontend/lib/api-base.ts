/** Public FastAPI origin (no trailing slash). Defaults to local uvicorn. */
export function getApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  if (!raw) {
    return "http://127.0.0.1:8000";
  }
  return raw.replace(/\/+$/, "");
}
