"use client";

import { ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { BusinessHoursEditor } from "@/components/onboarding/BusinessHoursEditor";
import { ColorModeToggle } from "@/components/dashboard/shell/ColorModeToggle";
import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import {
  BookingsApiError,
  getTenantCalendarContext,
} from "@/lib/bookings-api";
import { findExistingTenantId } from "@/lib/ensure-tenant";
import {
  defaultHours,
  hoursFromBusinessHoursPayload,
  toBusinessHoursPayload,
  validateHours,
  type DayHoursRow,
  type DayKey,
} from "@/lib/onboarding-hours";
import { SignupApiError, updateBusinessHours } from "@/lib/signup-api";
import { getSupabase } from "@/lib/supabase";

import "@/components/auth/auth.css";

export function BusinessHoursSettingsScreen() {
  const router = useRouter();
  const { session } = useDashboard();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [hours, setHours] = useState<Record<DayKey, DayHoursRow>>(defaultHours);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const supabase = getSupabase();
        if (!supabase) {
          throw new BookingsApiError("Supabase is not configured.");
        }
        const nextTenantId = await findExistingTenantId(
          supabase,
          session.user.id,
        );
        if (!nextTenantId) {
          throw new BookingsApiError("No salon found for this account.");
        }
        const ctx = await getTenantCalendarContext(supabase, nextTenantId);
        if (cancelled) {
          return;
        }
        setTenantId(nextTenantId);
        setHours(hoursFromBusinessHoursPayload(ctx.businessHours));
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Could not load business hours.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [session.user.id]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!tenantId) {
      return;
    }
    const validationError = validateHours(hours);
    if (validationError) {
      setError(validationError);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await updateBusinessHours(
        tenantId,
        session.access_token,
        toBusinessHoursPayload(hours),
      );
      router.push("/dashboard/settings");
    } catch (err) {
      setError(
        err instanceof SignupApiError
          ? err.message
          : "Could not save business hours.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="sp-screen sp-screen-settings sp-profile-edit"
      onSubmit={handleSubmit}
    >
      <div className="sp-settings-sticky">
        <header className="sp-detail-nav">
          <button
            type="button"
            className="sp-detail-back"
            onClick={() => router.push("/dashboard/settings")}
          >
            <ChevronLeft size={22} strokeWidth={2} aria-hidden />
            Settings
          </button>
          <ColorModeToggle />
        </header>

        <header className="sp-page-header">
          <h1>Business hours</h1>
        </header>
      </div>

      <div className="sp-settings-scroll">
        <section className="sp-settings-block">
          <div className="sp-settings-block-head">
            <h2>Weekly schedule</h2>
          </div>
          {loading ? (
            <p className="sp-settings-inline-status">Loading hours…</p>
          ) : (
            <div className="sp-settings-editor-bridge">
              <BusinessHoursEditor
                layout="fields"
                hours={hours}
                busy={saving}
                error={error}
                onChange={setHours}
                onSubmit={() => undefined}
                onBack={() => undefined}
              />
            </div>
          )}
        </section>
      </div>

      <div className="sp-profile-edit-actions">
        <button
          type="button"
          className="sp-btn sp-btn-ghost"
          disabled={saving || loading}
          onClick={() => router.push("/dashboard/settings")}
        >
          Cancel
        </button>
        <button
          type="submit"
          className="sp-btn sp-btn-primary"
          disabled={saving || loading || !tenantId}
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </form>
  );
}
