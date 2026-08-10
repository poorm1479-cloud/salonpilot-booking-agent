import {
  createTenant,
  SignupApiError,
  type CreateTenantResponse,
} from "@/lib/signup-api";
import {
  clearStoredTenantId,
  getStoredTenantId,
  setStoredTenantId,
} from "@/lib/tenant-storage";
import type { SupabaseClient } from "@supabase/supabase-js";

export type TenantStudioUpdate = {
  name: string;
  address: string;
  phone?: string | null;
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
  const address = input.address.trim();
  if (!name || !address) {
    throw new SignupApiError("Studio name and location are required.");
  }

  const phone = input.phone?.trim() || null;
  const { error } = await supabase
    .from("tenants")
    .update({
      name,
      address,
      transfer_phone_number: phone,
    })
    .eq("id", tenantId);

  if (error) {
    throw new SignupApiError(error.message);
  }
}
