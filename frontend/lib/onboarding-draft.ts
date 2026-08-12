import type { StudioDraft } from "@/components/onboarding/StudioStep";
import { extractZipFromAddress } from "@/lib/address-timezone";
import type { DayHoursRow, DayKey } from "@/lib/onboarding-hours";
import type { EditableService } from "@/lib/onboarding-services";

const STORAGE_PREFIX = "booking-agent:onboarding-draft:";
const DRAFT_VERSION = 1 as const;

export type PersistedOnboardingView =
  | "website"
  | "studio"
  | "hours"
  | "services"
  | "done";

export type OnboardingDraft = {
  version: typeof DRAFT_VERSION;
  view: PersistedOnboardingView;
  websiteUrl: string;
  tenantId: string | null;
  studio: StudioDraft;
  studioAutofill: Partial<Record<keyof StudioDraft, boolean>>;
  services: EditableService[];
  hours: Record<DayKey, DayHoursRow>;
  hoursAutofilled: boolean | null;
  hoursSourceHint: string | null;
  bookUrl: string | null;
};

function storageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

function isPersistedView(value: unknown): value is PersistedOnboardingView {
  return (
    value === "website" ||
    value === "studio" ||
    value === "hours" ||
    value === "services" ||
    value === "done"
  );
}

export function loadOnboardingDraft(userId: string): OnboardingDraft | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(storageKey(userId));
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<OnboardingDraft>;
    if (parsed.version !== DRAFT_VERSION || !isPersistedView(parsed.view)) {
      return null;
    }
    if (!parsed.studio || !parsed.hours || !Array.isArray(parsed.services)) {
      return null;
    }
    return {
      version: DRAFT_VERSION,
      view: parsed.view,
      websiteUrl: String(parsed.websiteUrl ?? ""),
      tenantId:
        typeof parsed.tenantId === "string" && parsed.tenantId
          ? parsed.tenantId
          : null,
      studio: {
        name: String(parsed.studio.name ?? ""),
        location: String(parsed.studio.location ?? ""),
        phone: String(parsed.studio.phone ?? ""),
        zipCode: String(
          parsed.studio.zipCode ??
            extractZipFromAddress(String(parsed.studio.location ?? "")) ??
            "",
        ),
        timezone: String(parsed.studio.timezone ?? ""),
      },
      studioAutofill: parsed.studioAutofill ?? {},
      services: parsed.services,
      hours: parsed.hours,
      hoursAutofilled:
        typeof parsed.hoursAutofilled === "boolean"
          ? parsed.hoursAutofilled
          : null,
      hoursSourceHint:
        typeof parsed.hoursSourceHint === "string"
          ? parsed.hoursSourceHint
          : null,
      bookUrl: typeof parsed.bookUrl === "string" ? parsed.bookUrl : null,
    };
  } catch {
    return null;
  }
}

export function saveOnboardingDraft(
  userId: string,
  draft: Omit<OnboardingDraft, "version">,
): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const payload: OnboardingDraft = { version: DRAFT_VERSION, ...draft };
    window.sessionStorage.setItem(storageKey(userId), JSON.stringify(payload));
  } catch {
    // Ignore quota / private-mode failures; draft is best-effort.
  }
}

export function clearOnboardingDraft(userId: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.removeItem(storageKey(userId));
  } catch {
    // ignore
  }
}

export function toPersistedView(view: string): PersistedOnboardingView | null {
  if (isPersistedView(view)) {
    return view;
  }
  // Mid-import should resume at the website step with the URL still filled.
  if (view === "importing") {
    return "website";
  }
  return null;
}
