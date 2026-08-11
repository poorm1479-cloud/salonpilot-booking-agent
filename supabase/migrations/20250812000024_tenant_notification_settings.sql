-- Owner-facing notification preferences (Settings → Notifications).
-- Sending pipelines are separate; this table only stores prefs.

CREATE TABLE IF NOT EXISTS public.tenant_notification_settings (
  tenant_id UUID PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  push_enabled BOOLEAN NOT NULL DEFAULT true,
  sms_reminders_enabled BOOLEAN NOT NULL DEFAULT true,
  email_confirmations_enabled BOOLEAN NOT NULL DEFAULT true,
  birthday_alerts_enabled BOOLEAN NOT NULL DEFAULT true,
  inactive_client_alerts_enabled BOOLEAN NOT NULL DEFAULT true,
  reminder_offset_hours INTEGER NOT NULL DEFAULT 24
    CHECK (reminder_offset_hours > 0),
  inactive_days_threshold INTEGER NOT NULL DEFAULT 30
    CHECK (inactive_days_threshold > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.tenant_notification_settings IS
  'Per-tenant notification preferences from Settings; does not send messages by itself';
COMMENT ON COLUMN public.tenant_notification_settings.reminder_offset_hours IS
  'Hours before appointment to send SMS reminders';
COMMENT ON COLUMN public.tenant_notification_settings.inactive_days_threshold IS
  'Days without a visit before inactive-client alerts fire';

CREATE OR REPLACE FUNCTION public.set_tenant_notification_settings_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tenant_notification_settings_set_updated_at
  ON public.tenant_notification_settings;

CREATE TRIGGER tenant_notification_settings_set_updated_at
  BEFORE UPDATE ON public.tenant_notification_settings
  FOR EACH ROW
  EXECUTE PROCEDURE public.set_tenant_notification_settings_updated_at();

ALTER TABLE public.tenant_notification_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_notification_settings_tenant_select
  ON public.tenant_notification_settings
  FOR SELECT
  USING (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY tenant_notification_settings_tenant_insert
  ON public.tenant_notification_settings
  FOR INSERT
  WITH CHECK (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY tenant_notification_settings_tenant_update
  ON public.tenant_notification_settings
  FOR UPDATE
  USING (tenant_id IN (SELECT public.auth_user_tenant_ids()))
  WITH CHECK (tenant_id IN (SELECT public.auth_user_tenant_ids()));

GRANT SELECT, INSERT, UPDATE ON TABLE public.tenant_notification_settings TO authenticated;
