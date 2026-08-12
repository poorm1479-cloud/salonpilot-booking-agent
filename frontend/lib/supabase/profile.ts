/** Direct Supabase access for profiles / onboarding status (RLS). Not an HTTP API. */
import type { Session, SupabaseClient } from "@supabase/supabase-js";

export type AccountIntent = "runs_salon" | "works_at_salon";

export type SelectedPlan = "basic" | "plus" | "premium";

export type OnboardingStatus =
  | "pending"
  | "intent_selected"
  | "awaiting_invite"
  | "services_in_progress"
  | "services_confirmed"
  | "hours_confirmed"
  | "done";

export type Profile = {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  account_intent: AccountIntent | null;
  onboarding_status: OnboardingStatus;
  selected_plan: SelectedPlan | null;
};

const PROFILE_SELECT =
  "id, username, display_name, avatar_url, account_intent, onboarding_status, selected_plan";

export class ProfileApiError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "ProfileApiError";
    this.status = status;
  }
}

export async function ensureProfileRow(
  supabase: SupabaseClient,
  userId: string,
): Promise<void> {
  const { error } = await supabase.from("profiles").upsert(
    { id: userId },
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (error) {
    throw new ProfileApiError(error.message);
  }
}

export async function fetchMyProfile(
  supabase: SupabaseClient,
  session: Session,
): Promise<Profile> {
  const { data, error } = await supabase
    .from("profiles")
    .select(PROFILE_SELECT)
    .eq("id", session.user.id)
    .maybeSingle();

  if (error) {
    throw new ProfileApiError(error.message);
  }
  if (data) {
    return data as Profile;
  }

  // First login / missed trigger: create once, then select.
  await ensureProfileRow(supabase, session.user.id);

  const { data: created, error: createdError } = await supabase
    .from("profiles")
    .select(PROFILE_SELECT)
    .eq("id", session.user.id)
    .maybeSingle();

  if (createdError) {
    throw new ProfileApiError(createdError.message);
  }
  if (!created) {
    throw new ProfileApiError("Profile not found", 404);
  }
  return created as Profile;
}

export type ProfileUpdateInput = {
  display_name: string;
  avatar_url?: string | null;
};

export async function updateMyProfile(
  supabase: SupabaseClient,
  userId: string,
  input: ProfileUpdateInput,
): Promise<Profile> {
  await ensureProfileRow(supabase, userId);

  const display_name = input.display_name.trim();
  const patch: Record<string, string | null> = {
    display_name: display_name || null,
  };
  if ("avatar_url" in input) {
    patch.avatar_url = input.avatar_url?.trim() || null;
  }

  const { data, error } = await supabase
    .from("profiles")
    .update(patch)
    .eq("id", userId)
    .select(PROFILE_SELECT)
    .single();

  if (error) {
    throw new ProfileApiError(error.message);
  }
  return data as Profile;
}

export async function saveAccountIntent(
  supabase: SupabaseClient,
  userId: string,
  accountIntent: AccountIntent,
): Promise<Profile> {
  await ensureProfileRow(supabase, userId);

  const onboarding_status: OnboardingStatus =
    accountIntent === "works_at_salon"
      ? "awaiting_invite"
      : "services_in_progress";

  const { data, error } = await supabase
    .from("profiles")
    .update({
      account_intent: accountIntent,
      onboarding_status,
    })
    .eq("id", userId)
    .select(PROFILE_SELECT)
    .single();

  if (error) {
    throw new ProfileApiError(error.message);
  }
  return data as Profile;
}

export async function markServicesConfirmed(
  supabase: SupabaseClient,
  userId: string,
): Promise<Profile> {
  await ensureProfileRow(supabase, userId);

  const { data, error } = await supabase
    .from("profiles")
    .update({
      onboarding_status: "services_confirmed",
      account_intent: "runs_salon",
    })
    .eq("id", userId)
    .select(PROFILE_SELECT)
    .single();

  if (error) {
    throw new ProfileApiError(error.message);
  }
  return data as Profile;
}

export async function markHoursConfirmed(
  supabase: SupabaseClient,
  userId: string,
): Promise<Profile> {
  await ensureProfileRow(supabase, userId);

  const { data, error } = await supabase
    .from("profiles")
    .update({
      onboarding_status: "hours_confirmed",
      account_intent: "runs_salon",
    })
    .eq("id", userId)
    .select(PROFILE_SELECT)
    .single();

  if (error) {
    throw new ProfileApiError(error.message);
  }
  return data as Profile;
}

export async function saveSelectedPlanAndFinish(
  supabase: SupabaseClient,
  userId: string,
  selectedPlan: SelectedPlan,
): Promise<Profile> {
  await ensureProfileRow(supabase, userId);

  const { data, error } = await supabase
    .from("profiles")
    .update({
      selected_plan: selectedPlan,
      onboarding_status: "done",
      account_intent: "runs_salon",
    })
    .eq("id", userId)
    .select(PROFILE_SELECT)
    .single();

  if (error) {
    throw new ProfileApiError(error.message);
  }
  return data as Profile;
}

export async function updateSelectedPlan(
  supabase: SupabaseClient,
  userId: string,
  selectedPlan: SelectedPlan,
): Promise<Profile> {
  await ensureProfileRow(supabase, userId);

  const { data, error } = await supabase
    .from("profiles")
    .update({
      selected_plan: selectedPlan,
    })
    .eq("id", userId)
    .select(PROFILE_SELECT)
    .single();

  if (error) {
    throw new ProfileApiError(error.message);
  }
  return data as Profile;
}

/** @deprecated Prefer saveSelectedPlanAndFinish after pricing step. */
export async function markOnboardingDone(
  supabase: SupabaseClient,
  userId: string,
): Promise<Profile> {
  await ensureProfileRow(supabase, userId);

  const { data, error } = await supabase
    .from("profiles")
    .update({
      onboarding_status: "done",
      account_intent: "runs_salon",
    })
    .eq("id", userId)
    .select(PROFILE_SELECT)
    .single();

  if (error) {
    throw new ProfileApiError(error.message);
  }
  return data as Profile;
}
