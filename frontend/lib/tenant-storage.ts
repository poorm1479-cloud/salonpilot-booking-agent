export const TENANT_STORAGE_KEY = "salon_tenant_id";

export function getStoredTenantId(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  const value = window.localStorage.getItem(TENANT_STORAGE_KEY)?.trim();
  return value || null;
}

export function setStoredTenantId(tenantId: string): void {
  window.localStorage.setItem(TENANT_STORAGE_KEY, tenantId);
}

export function clearStoredTenantId(): void {
  window.localStorage.removeItem(TENANT_STORAGE_KEY);
}
