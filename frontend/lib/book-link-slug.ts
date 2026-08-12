import {
  getTenantBookLink,
  SignupApiError,
  updateTenantPublicSlug,
} from "@/lib/http/signup";

export const BOOK_LINK_CHANGE_EVENT = "salonpilot:book-link-change";
export const TENANT_BRAND_CHANGE_EVENT = "salonpilot:tenant-brand-change";

const SLUG_RE = /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/;

/** Mirrors Postgres slugify_tenant_name(). */
export function slugifyTenantName(name: string): string {
  let slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (slug.length < 2) {
    slug = "salon";
  }

  if (slug.length > 32) {
    slug = slug.slice(0, 32).replace(/-+$/, "");
    if (slug.length < 2) {
      slug = "salon";
    }
  }

  return slug;
}

function slugCandidatesFromName(name: string): string[] {
  const base = slugifyTenantName(name);
  const candidates = [base];

  for (let suffix = 2; suffix <= 99; suffix += 1) {
    const suffixText = `-${suffix}`;
    const trimmedBase = base
      .slice(0, Math.max(1, 32 - suffixText.length))
      .replace(/-+$/, "");
    candidates.push(`${trimmedBase}${suffixText}`);
  }

  return candidates.filter(
    (candidate) =>
      SLUG_RE.test(candidate) &&
      candidate.length >= 2 &&
      candidate.length <= 32,
  );
}

export function notifyBookLinkChanged(publicSlug: string): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(
    new CustomEvent(BOOK_LINK_CHANGE_EVENT, {
      detail: { publicSlug },
    }),
  );
}

export function notifyTenantBrandChanged(name: string, publicSlug?: string): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(
    new CustomEvent(TENANT_BRAND_CHANGE_EVENT, {
      detail: { name, publicSlug },
    }),
  );
}

/** Update /book/{slug} when the salon brand name changes. */
export async function syncTenantBookSlugFromBrandName(
  tenantId: string,
  accessToken: string,
  brandName: string,
): Promise<string | null> {
  const trimmed = brandName.trim();
  if (!trimmed) {
    return null;
  }

  const link = await getTenantBookLink(tenantId, accessToken);
  const currentSlug = link.public_slug.toLowerCase();
  const targetBase = slugifyTenantName(trimmed);

  if (targetBase === currentSlug) {
    return link.public_slug;
  }

  for (const candidate of slugCandidatesFromName(trimmed)) {
    if (candidate === currentSlug) {
      return link.public_slug;
    }

    try {
      const result = await updateTenantPublicSlug(
        tenantId,
        accessToken,
        candidate,
      );
      notifyBookLinkChanged(result.public_slug);
      notifyTenantBrandChanged(trimmed, result.public_slug);
      return result.public_slug;
    } catch (err) {
      if (err instanceof SignupApiError && err.status === 409) {
        continue;
      }
      throw err;
    }
  }

  throw new SignupApiError("Could not generate a unique booking link.");
}
