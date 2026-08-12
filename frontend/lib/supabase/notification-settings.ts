/** Direct Supabase access for tenant notification settings (RLS). Not an HTTP API. */
import { SignupApiError } from "@/lib/http/signup";
import type { SupabaseClient } from "@supabase/supabase-js";

export const REMINDER_OFFSET_HOURS_OPTIONS = [24, 12, 2, 1] as const;

export type ReminderOffsetHours =
  (typeof REMINDER_OFFSET_HOURS_OPTIONS)[number];

export type TenantNotificationSettings = {
  tenant_id: string;
  push_enabled: boolean;
  sms_reminders_enabled: boolean;
  email_confirmations_enabled: boolean;
  birthday_alerts_enabled: boolean;
  inactive_client_alerts_enabled: boolean;
  reminder_offset_hours: number;
  inactive_days_threshold: number;
};

export type TenantNotificationSettingsPatch = Partial<
  Omit<TenantNotificationSettings, "tenant_id">
>;

const DEFAULTS = {
  push_enabled: true,
  sms_reminders_enabled: true,
  email_confirmations_enabled: true,
  birthday_alerts_enabled: true,
  inactive_client_alerts_enabled: true,
  reminder_offset_hours: 24,
  inactive_days_threshold: 30,
} as const;

function coerceSettings(
  tenantId: string,
  row: Record<string, unknown> | null,
): TenantNotificationSettings {
  return {
    tenant_id: tenantId,
    push_enabled:
      typeof row?.push_enabled === "boolean"
        ? row.push_enabled
        : DEFAULTS.push_enabled,
    sms_reminders_enabled:
      typeof row?.sms_reminders_enabled === "boolean"
        ? row.sms_reminders_enabled
        : DEFAULTS.sms_reminders_enabled,
    email_confirmations_enabled:
      typeof row?.email_confirmations_enabled === "boolean"
        ? row.email_confirmations_enabled
        : DEFAULTS.email_confirmations_enabled,
    birthday_alerts_enabled:
      typeof row?.birthday_alerts_enabled === "boolean"
        ? row.birthday_alerts_enabled
        : DEFAULTS.birthday_alerts_enabled,
    inactive_client_alerts_enabled:
      typeof row?.inactive_client_alerts_enabled === "boolean"
        ? row.inactive_client_alerts_enabled
        : DEFAULTS.inactive_client_alerts_enabled,
    reminder_offset_hours:
      typeof row?.reminder_offset_hours === "number"
        ? row.reminder_offset_hours
        : DEFAULTS.reminder_offset_hours,
    inactive_days_threshold:
      typeof row?.inactive_days_threshold === "number"
        ? row.inactive_days_threshold
        : DEFAULTS.inactive_days_threshold,
  };
}

export function formatReminderOffsetLabel(hours: number): string {
  return `${hours}h before`;
}

export function nextReminderOffsetHours(current: number): ReminderOffsetHours {
  const index = REMINDER_OFFSET_HOURS_OPTIONS.indexOf(
    current as ReminderOffsetHours,
  );
  if (index < 0) {
    return REMINDER_OFFSET_HOURS_OPTIONS[0];
  }
  return REMINDER_OFFSET_HOURS_OPTIONS[
    (index + 1) % REMINDER_OFFSET_HOURS_OPTIONS.length
  ];
}

/** Load settings, inserting default row on first visit. */
export async function getOrCreateTenantNotificationSettings(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<TenantNotificationSettings> {
  const { data, error } = await supabase
    .from("tenant_notification_settings")
    .select(
      "tenant_id, push_enabled, sms_reminders_enabled, email_confirmations_enabled, birthday_alerts_enabled, inactive_client_alerts_enabled, reminder_offset_hours, inactive_days_threshold",
    )
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (error) {
    throw new SignupApiError(error.message);
  }
  if (data) {
    return coerceSettings(tenantId, data as Record<string, unknown>);
  }

  const { data: inserted, error: insertError } = await supabase
    .from("tenant_notification_settings")
    .insert({ tenant_id: tenantId, ...DEFAULTS })
    .select(
      "tenant_id, push_enabled, sms_reminders_enabled, email_confirmations_enabled, birthday_alerts_enabled, inactive_client_alerts_enabled, reminder_offset_hours, inactive_days_threshold",
    )
    .single();

  if (insertError) {
    // Race: another tab may have inserted — re-read.
    const { data: again, error: againError } = await supabase
      .from("tenant_notification_settings")
      .select(
        "tenant_id, push_enabled, sms_reminders_enabled, email_confirmations_enabled, birthday_alerts_enabled, inactive_client_alerts_enabled, reminder_offset_hours, inactive_days_threshold",
      )
      .eq("tenant_id", tenantId)
      .maybeSingle();
    if (againError) {
      throw new SignupApiError(againError.message);
    }
    if (again) {
      return coerceSettings(tenantId, again as Record<string, unknown>);
    }
    throw new SignupApiError(insertError.message);
  }

  return coerceSettings(tenantId, inserted as Record<string, unknown>);
}

export async function updateTenantNotificationSettings(
  supabase: SupabaseClient,
  tenantId: string,
  patch: TenantNotificationSettingsPatch,
): Promise<TenantNotificationSettings> {
  const { data, error } = await supabase
    .from("tenant_notification_settings")
    .update(patch)
    .eq("tenant_id", tenantId)
    .select(
      "tenant_id, push_enabled, sms_reminders_enabled, email_confirmations_enabled, birthday_alerts_enabled, inactive_client_alerts_enabled, reminder_offset_hours, inactive_days_threshold",
    )
    .maybeSingle();

  if (error) {
    throw new SignupApiError(error.message);
  }
  if (!data) {
    // Row missing — create then apply patch.
    await getOrCreateTenantNotificationSettings(supabase, tenantId);
    const { data: retried, error: retryError } = await supabase
      .from("tenant_notification_settings")
      .update(patch)
      .eq("tenant_id", tenantId)
      .select(
        "tenant_id, push_enabled, sms_reminders_enabled, email_confirmations_enabled, birthday_alerts_enabled, inactive_client_alerts_enabled, reminder_offset_hours, inactive_days_threshold",
      )
      .single();
    if (retryError) {
      throw new SignupApiError(retryError.message);
    }
    return coerceSettings(tenantId, retried as Record<string, unknown>);
  }

  return coerceSettings(tenantId, data as Record<string, unknown>);
}
