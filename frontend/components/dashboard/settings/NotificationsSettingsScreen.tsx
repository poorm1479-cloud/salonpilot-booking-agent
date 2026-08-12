"use client";

import {
  AlarmClock,
  Bell,
  Cake,
  Ghost,
  Mail,
  MessageCircle,
} from "lucide-react";
import { useEffect, useState } from "react";

import { SettingsCategoryLayout } from "@/components/dashboard/settings/SettingsCategoryLayout";
import { SettingsRowList } from "@/components/dashboard/settings/settings-ui";
import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import {
  formatReminderOffsetLabel,
  getOrCreateTenantNotificationSettings,
  nextReminderOffsetHours,
  updateTenantNotificationSettings,
  type TenantNotificationSettingsPatch,
} from "@/lib/supabase/notification-settings";
import { getSupabase } from "@/lib/supabase/client";

export function NotificationsSettingsScreen() {
  const supabase = getSupabase();
  const { tenantId: bootTenantId } = useDashboard();

  const [pushOn, setPushOn] = useState(true);
  const [smsOn, setSmsOn] = useState(true);
  const [emailOn, setEmailOn] = useState(true);
  const [birthdayOn, setBirthdayOn] = useState(true);
  const [inactiveOn, setInactiveOn] = useState(true);
  const [reminderOffsetHours, setReminderOffsetHours] = useState(24);
  const [notifReady, setNotifReady] = useState(false);
  const [notifSaving, setNotifSaving] = useState(false);
  const [tenantId, setTenantId] = useState<string | null>(bootTenantId);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (!supabase || !bootTenantId) {
        setNotifReady(false);
        return;
      }

      try {
        const notif = await getOrCreateTenantNotificationSettings(
          supabase,
          bootTenantId,
        );
        if (cancelled) {
          return;
        }
        setTenantId(bootTenantId);
        setPushOn(notif.push_enabled);
        setSmsOn(notif.sms_reminders_enabled);
        setEmailOn(notif.email_confirmations_enabled);
        setBirthdayOn(notif.birthday_alerts_enabled);
        setInactiveOn(notif.inactive_client_alerts_enabled);
        setReminderOffsetHours(notif.reminder_offset_hours);
        setNotifReady(true);
      } catch {
        if (!cancelled) {
          setNotifReady(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [bootTenantId, supabase]);

  async function persistNotificationPatch(
    patch: TenantNotificationSettingsPatch,
    rollback: () => void,
  ) {
    if (!supabase || !tenantId || !notifReady) {
      rollback();
      return;
    }
    setNotifSaving(true);
    try {
      const saved = await updateTenantNotificationSettings(
        supabase,
        tenantId,
        patch,
      );
      setPushOn(saved.push_enabled);
      setSmsOn(saved.sms_reminders_enabled);
      setEmailOn(saved.email_confirmations_enabled);
      setBirthdayOn(saved.birthday_alerts_enabled);
      setInactiveOn(saved.inactive_client_alerts_enabled);
      setReminderOffsetHours(saved.reminder_offset_hours);
    } catch {
      rollback();
    } finally {
      setNotifSaving(false);
    }
  }

  function handlePushChange(next: boolean) {
    const prev = pushOn;
    setPushOn(next);
    void persistNotificationPatch({ push_enabled: next }, () => setPushOn(prev));
  }

  function handleSmsChange(next: boolean) {
    const prev = smsOn;
    setSmsOn(next);
    void persistNotificationPatch(
      { sms_reminders_enabled: next },
      () => setSmsOn(prev),
    );
  }

  function handleEmailChange(next: boolean) {
    const prev = emailOn;
    setEmailOn(next);
    void persistNotificationPatch(
      { email_confirmations_enabled: next },
      () => setEmailOn(prev),
    );
  }

  function handleBirthdayChange(next: boolean) {
    const prev = birthdayOn;
    setBirthdayOn(next);
    void persistNotificationPatch(
      { birthday_alerts_enabled: next },
      () => setBirthdayOn(prev),
    );
  }

  function handleInactiveChange(next: boolean) {
    const prev = inactiveOn;
    setInactiveOn(next);
    void persistNotificationPatch(
      { inactive_client_alerts_enabled: next },
      () => setInactiveOn(prev),
    );
  }

  function handleReminderTimingCycle() {
    const prev = reminderOffsetHours;
    const next = nextReminderOffsetHours(prev);
    setReminderOffsetHours(next);
    void persistNotificationPatch(
      { reminder_offset_hours: next },
      () => setReminderOffsetHours(prev),
    );
  }

  const toggleDisabled = !notifReady || notifSaving;

  return (
    <SettingsCategoryLayout title="Notifications">
      <section className="sp-settings-block">
        <SettingsRowList
          rows={[
            {
              id: "push",
              kind: "toggle",
              label: "Push Notifications",
              subtitle: "New bookings, reminders",
              icon: Bell,
              tone: "accent",
              checked: pushOn,
              disabled: toggleDisabled,
              onChange: handlePushChange,
            },
            {
              id: "sms",
              kind: "toggle",
              label: "SMS Reminders",
              subtitle: "Auto-send to clients before appointments",
              icon: MessageCircle,
              tone: "muted",
              checked: smsOn,
              disabled: toggleDisabled,
              onChange: handleSmsChange,
            },
            {
              id: "reminder-timing",
              kind: "nav",
              label: "Reminder Timing",
              subtitle: "When to send reminders",
              icon: AlarmClock,
              tone: "accent",
              value: formatReminderOffsetLabel(reminderOffsetHours),
              onClick:
                notifReady && !notifSaving
                  ? handleReminderTimingCycle
                  : undefined,
            },
            {
              id: "email",
              kind: "toggle",
              label: "Email Confirmations",
              subtitle: "Send booking confirmation emails",
              icon: Mail,
              tone: "muted",
              checked: emailOn,
              disabled: toggleDisabled,
              onChange: handleEmailChange,
            },
            {
              id: "birthday",
              kind: "toggle",
              label: "Birthday Alerts",
              subtitle: "Get notified about upcoming birthdays",
              icon: Cake,
              tone: "accent",
              checked: birthdayOn,
              disabled: toggleDisabled,
              onChange: handleBirthdayChange,
            },
            {
              id: "inactive",
              kind: "toggle",
              label: "Inactive Client Alerts",
              subtitle: "Flag clients with no visit in 30+ days",
              icon: Ghost,
              tone: "muted",
              checked: inactiveOn,
              disabled: toggleDisabled,
              onChange: handleInactiveChange,
            },
          ]}
        />
      </section>
    </SettingsCategoryLayout>
  );
}
