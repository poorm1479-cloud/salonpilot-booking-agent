/** Matches US ZIP (5 digits, optional +4) — same rule as backend tenants API. */
const US_ZIP_RE = /\b(\d{5})(?:-\d{4})?\b/;

export function extractZipFromAddress(address: string): string | null {
  const match = US_ZIP_RE.exec(address.trim());
  return match?.[1] ?? null;
}

/** Persist zip with address when tenants table has no separate zip column. */
export function mergeAddressWithZip(address: string, zipCode: string): string {
  const trimmedAddress = address.trim();
  const trimmedZip = zipCode.trim();
  if (!trimmedAddress) {
    return trimmedZip;
  }
  if (!trimmedZip) {
    return trimmedAddress;
  }
  if (trimmedAddress.includes(trimmedZip)) {
    return trimmedAddress;
  }
  return `${trimmedAddress}, ${trimmedZip}`;
}

export const TENANT_TIMEZONE_CHANGE_EVENT = "salonpilot:tenant-timezone-change";

export function notifyTenantTimezoneChange(timezone: string): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(
    new CustomEvent(TENANT_TIMEZONE_CHANGE_EVENT, {
      detail: { timezone },
    }),
  );
}
