/**
 * Tenant membership / studio fields via Supabase; createTenant via FastAPI.
 * Membership lookup + business info CRUD: Supabase. Salon bootstrap: HTTP.
 */
import {
  createTenant,
  SignupApiError,
  type CreateTenantResponse,
} from "@/lib/http/signup";
import {
  clearStoredTenantId,
  getStoredTenantId,
  setStoredTenantId,
} from "@/lib/tenant-storage";
import { mergeAddressWithZip } from "@/lib/address-timezone";
import type { SupabaseClient } from "@supabase/supabase-js";

export type TenantStudioUpdate = {
  name: string;
  address: string;
  zipCode: string;
  timezone: string;
  phone?: string | null;
};

export type TenantBusinessInfo = {
  name: string;
  address: string;
  timezone: string;
  business_phone: string | null;
  website: string | null;
  logo_url: string | null;
};

export type TenantBrandUpdate = {
  name: string;
  logo_url?: string | null;
};

export type TenantBusinessInfoUpdate = {
  name: string;
  address: string;
  zipCode: string;
  timezone: string;
  businessPhone?: string | null;
  website?: string | null;
};

const PLACEHOLDER_SALON_NAME = "My salon";
const PLACEHOLDER_ADDRESS = "Address pending";
const PLACEHOLDER_ZIP = "10001";
const PLACEHOLDER_TIMEZONE = "America/New_York";

export async function findExistingTenantId(
  supabase: SupabaseClient,
  userId: string,
): Promise<string | null> {
  const stored = getStoredTenantId();
  if (stored) {
    const { data, error } = await supabase
      .from("tenant_members")
      .select("tenant_id")
      .eq("auth_user_id", userId)
      .eq("tenant_id", stored)
      .maybeSingle();

    if (error) {
      throw new SignupApiError(error.message);
    }
    if (data?.tenant_id) {
      return data.tenant_id;
    }
    // Stale debug/onboarding value — do not insert against a foreign tenant.
    clearStoredTenantId();
  }

  const { data, error } = await supabase
    .from("tenant_members")
    .select("tenant_id")
    .eq("auth_user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new SignupApiError(error.message);
  }
  if (data?.tenant_id) {
    setStoredTenantId(data.tenant_id);
    return data.tenant_id;
  }
  return null;
}

export async function ensureOnboardingTenant(
  supabase: SupabaseClient,
  userId: string,
  accessToken: string,
): Promise<string> {
  const existing = await findExistingTenantId(supabase, userId);
  if (existing) {
    return existing;
  }

  const created: CreateTenantResponse = await createTenant({
    accessToken,
    salonName: PLACEHOLDER_SALON_NAME,
    address: PLACEHOLDER_ADDRESS,
    zipCode: PLACEHOLDER_ZIP,
    confirmedTimezone: PLACEHOLDER_TIMEZONE,
  });
  setStoredTenantId(created.tenant_id);
  return created.tenant_id;
}

export async function updateTenantStudio(
  supabase: SupabaseClient,
  tenantId: string,
  input: TenantStudioUpdate,
): Promise<void> {
  const name = input.name.trim();
  const zipCode = input.zipCode.trim();
  const address = mergeAddressWithZip(input.address.trim(), zipCode);
  const timezone = input.timezone.trim();
  if (!name || !input.address.trim()) {
    throw new SignupApiError("Studio name and location are required.");
  }
  if (!zipCode) {
    throw new SignupApiError("Zip code is required.");
  }
  if (!timezone) {
    throw new SignupApiError("Timezone is required.");
  }

  const phone = input.phone?.trim() || null;
  const { error } = await supabase
    .from("tenants")
    .update({
      name,
      address,
      timezone,
      transfer_phone_number: phone,
    })
    .eq("id", tenantId);

  if (error) {
    throw new SignupApiError(error.message);
  }
}

export async function getTenantBusinessInfo(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<TenantBusinessInfo> {
  const { data, error } = await supabase
    .from("tenants")
    .select("name, address, timezone, business_phone, website, logo_url")
    .eq("id", tenantId)
    .maybeSingle();

  if (error) {
    throw new SignupApiError(error.message);
  }
  if (!data) {
    throw new SignupApiError("Salon not found.");
  }

  return {
    name: typeof data.name === "string" ? data.name : "",
    address: typeof data.address === "string" ? data.address : "",
    timezone:
      typeof data.timezone === "string" && data.timezone.trim()
        ? data.timezone.trim()
        : "America/Los_Angeles",
    business_phone:
      typeof data.business_phone === "string" ? data.business_phone : null,
    website: typeof data.website === "string" ? data.website : null,
    logo_url: typeof data.logo_url === "string" ? data.logo_url : null,
  };
}

export async function updateTenantLogo(
  supabase: SupabaseClient,
  tenantId: string,
  logoUrl: string | null,
): Promise<void> {
  const { error } = await supabase
    .from("tenants")
    .update({ logo_url: logoUrl?.trim() || null })
    .eq("id", tenantId);

  if (error) {
    throw new SignupApiError(error.message);
  }
}

export async function updateTenantBrand(
  supabase: SupabaseClient,
  tenantId: string,
  input: TenantBrandUpdate,
): Promise<void> {
  const name = input.name.trim();
  if (!name) {
    throw new SignupApiError("Brand name is required.");
  }

  const patch: Record<string, string | null> = { name };
  if ("logo_url" in input) {
    patch.logo_url = input.logo_url?.trim() || null;
  }

  const { error } = await supabase
    .from("tenants")
    .update(patch)
    .eq("id", tenantId);

  if (error) {
    throw new SignupApiError(error.message);
  }
}

export async function updateTenantBusinessInfo(
  supabase: SupabaseClient,
  tenantId: string,
  input: TenantBusinessInfoUpdate,
): Promise<void> {
  const name = input.name.trim();
  const zipCode = input.zipCode.trim();
  const address = mergeAddressWithZip(input.address.trim(), zipCode);
  const timezone = input.timezone.trim();
  if (!name || !input.address.trim()) {
    throw new SignupApiError("Business name and address are required.");
  }
  if (!zipCode) {
    throw new SignupApiError("Zip code is required.");
  }
  if (!timezone) {
    throw new SignupApiError("Timezone is required.");
  }

  const businessPhone = input.businessPhone?.trim() || null;
  const website = input.website?.trim() || null;

  const { error } = await supabase
    .from("tenants")
    .update({
      name,
      address,
      timezone,
      business_phone: businessPhone,
      website,
    })
    .eq("id", tenantId);

  if (error) {
    throw new SignupApiError(error.message);
  }
}
