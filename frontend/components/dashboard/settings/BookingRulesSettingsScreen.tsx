"use client";

import {
  Ban,
  CalendarDays,
  CheckCircle2,
  Timer,
} from "lucide-react";
import { useEffect, useState } from "react";

import { SettingsCategoryLayout } from "@/components/dashboard/settings/SettingsCategoryLayout";
import { SettingsRowList } from "@/components/dashboard/settings/settings-ui";
import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import {
  DEFAULT_BOOKING_RULES,
  formatAdvanceLabel,
  formatBufferLabel,
  formatCancellationLabel,
  getOrCreateTenantBookingRules,
  nextAdvanceDays,
  nextBufferMinutes,
  nextCancellationHours,
  updateTenantBookingRules,
  type BookingRulesSettings,
  type TenantBookingRulesPatch,
} from "@/lib/supabase/booking-rules";
import { getSupabase } from "@/lib/supabase/client";

export function BookingRulesSettingsScreen() {
  const supabase = getSupabase();
  const { tenantId: bootTenantId } = useDashboard();
  const [settings, setSettings] =
    useState<BookingRulesSettings>(DEFAULT_BOOKING_RULES);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tenantId, setTenantId] = useState<string | null>(bootTenantId);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (!supabase || !bootTenantId) {
        setReady(false);
        return;
      }
      try {
        const loaded = await getOrCreateTenantBookingRules(
          supabase,
          bootTenantId,
        );
        if (cancelled) {
          return;
        }
        setTenantId(bootTenantId);
        setSettings({
          bufferMinutes: loaded.bufferMinutes,
          advanceDays: loaded.advanceDays,
          autoConfirm: loaded.autoConfirm,
          cancellationHours: loaded.cancellationHours,
        });
        setReady(true);
      } catch {
        if (!cancelled) {
          setReady(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [bootTenantId, supabase]);

  async function persistPatch(
    patch: TenantBookingRulesPatch,
    rollback: () => void,
  ) {
    if (!supabase || !tenantId || !ready) {
      rollback();
      return;
    }
    setSaving(true);
    try {
      const saved = await updateTenantBookingRules(supabase, tenantId, patch);
      setSettings({
        bufferMinutes: saved.bufferMinutes,
        advanceDays: saved.advanceDays,
        autoConfirm: saved.autoConfirm,
        cancellationHours: saved.cancellationHours,
      });
    } catch {
      rollback();
    } finally {
      setSaving(false);
    }
  }

  function cycleBuffer() {
    const prev = settings.bufferMinutes;
    const next = nextBufferMinutes(prev);
    setSettings({ ...settings, bufferMinutes: next });
    void persistPatch({ bufferMinutes: next }, () =>
      setSettings((current) => ({ ...current, bufferMinutes: prev })),
    );
  }

  function cycleAdvance() {
    const prev = settings.advanceDays;
    const next = nextAdvanceDays(prev);
    setSettings({ ...settings, advanceDays: next });
    void persistPatch({ advanceDays: next }, () =>
      setSettings((current) => ({ ...current, advanceDays: prev })),
    );
  }

  function cycleCancellation() {
    const prev = settings.cancellationHours;
    const next = nextCancellationHours(prev);
    setSettings({ ...settings, cancellationHours: next });
    void persistPatch({ cancellationHours: next }, () =>
      setSettings((current) => ({ ...current, cancellationHours: prev })),
    );
  }

  function handleAutoConfirmChange(next: boolean) {
    const prev = settings.autoConfirm;
    setSettings({ ...settings, autoConfirm: next });
    void persistPatch({ autoConfirm: next }, () =>
      setSettings((current) => ({ ...current, autoConfirm: prev })),
    );
  }

  const canEdit = ready && !saving;

  return (
    <SettingsCategoryLayout title="Booking Rules">
      <section className="sp-settings-block">
        <SettingsRowList
          rows={[
            {
              id: "buffer",
              kind: "nav",
              label: "Buffer Time",
              subtitle: "Gap between appointments",
              icon: Timer,
              tone: "accent",
              value: formatBufferLabel(settings.bufferMinutes),
              onClick: canEdit ? cycleBuffer : undefined,
            },
            {
              id: "advance",
              kind: "nav",
              label: "Advance Booking",
              subtitle: "How far ahead clients can book",
              icon: CalendarDays,
              tone: "muted",
              value: formatAdvanceLabel(settings.advanceDays),
              onClick: canEdit ? cycleAdvance : undefined,
            },
            {
              id: "auto-confirm",
              kind: "toggle",
              label: "Auto-confirm Bookings",
              subtitle: "Skip manual approval",
              icon: CheckCircle2,
              tone: "accent",
              checked: settings.autoConfirm,
              onChange: handleAutoConfirmChange,
              disabled: !canEdit,
            },
            {
              id: "cancel-policy",
              kind: "nav",
              label: "Cancellation Policy",
              subtitle: "Minimum notice period",
              icon: Ban,
              tone: "muted",
              value: formatCancellationLabel(settings.cancellationHours),
              onClick: canEdit ? cycleCancellation : undefined,
            },
          ]}
        />
      </section>
    </SettingsCategoryLayout>
  );
}
