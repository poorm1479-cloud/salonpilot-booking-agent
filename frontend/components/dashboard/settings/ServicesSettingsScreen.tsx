"use client";

import { ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { PriceUnit, ServiceSource, ServiceType } from "@shared/services";

import { ServicesEditor } from "@/components/onboarding/ServicesEditor";
import { ServicesImportSheet } from "@/components/onboarding/ServicesImportSheet";
import { ColorModeToggle } from "@/components/dashboard/shell/ColorModeToggle";
import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import {
  BookingsApiError,
  getTenantAmenities,
  listSettingsServices,
} from "@/lib/bookings-api";
import { findExistingTenantId } from "@/lib/ensure-tenant";
import {
  emptyService,
  serviceRowsToEditable,
  toServiceCreate,
  validateEditableServices,
  type EditableService,
} from "@/lib/onboarding-services";
import { bulkReplaceServices, SignupApiError } from "@/lib/signup-api";
import { getSupabase } from "@/lib/supabase";

import "@/components/auth/auth.css";

function coerceServiceRows(
  rows: Awaited<ReturnType<typeof listSettingsServices>>,
): EditableService[] {
  return serviceRowsToEditable(
    rows.map((row) => ({
      id: row.id,
      name: row.name,
      category: row.category,
      duration_minutes: row.duration_minutes,
      price: row.price,
      price_min: row.price_min,
      price_max: row.price_max,
      price_unit: Object.values(PriceUnit).includes(row.price_unit as PriceUnit)
        ? (row.price_unit as PriceUnit)
        : null,
      service_type: Object.values(ServiceType).includes(
        row.service_type as ServiceType,
      )
        ? (row.service_type as ServiceType)
        : ServiceType.core,
      requires_consultation: row.requires_consultation,
      source: Object.values(ServiceSource).includes(row.source as ServiceSource)
        ? (row.source as ServiceSource)
        : ServiceSource.manual,
    })),
  );
}

export function ServicesSettingsScreen() {
  const router = useRouter();
  const { session } = useDashboard();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [amenities, setAmenities] = useState<string[]>([]);
  const [services, setServices] = useState<EditableService[]>([emptyService()]);
  const [importSheetOpen, setImportSheetOpen] = useState(false);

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
        const [rows, nextAmenities] = await Promise.all([
          listSettingsServices(supabase, nextTenantId),
          getTenantAmenities(supabase, nextTenantId),
        ]);
        if (cancelled) {
          return;
        }
        setTenantId(nextTenantId);
        setAmenities(nextAmenities);
        setServices(
          rows.length > 0 ? coerceServiceRows(rows) : [emptyService()],
        );
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Could not load services.",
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
    const validationError = validateEditableServices(services);
    if (validationError) {
      setError(validationError);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const payload = services
        .filter((row) => row.name.trim())
        .map(toServiceCreate);
      await bulkReplaceServices(
        tenantId,
        session.access_token,
        payload,
        amenities,
      );
      router.push("/dashboard/settings");
    } catch (err) {
      setError(
        err instanceof SignupApiError
          ? err.message
          : "Could not save services.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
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
            <h1>Services</h1>
          </header>
        </div>

        <div className="sp-settings-scroll">
          <section className="sp-settings-block">
            <div className="sp-settings-block-head">
              <h2>Service menu</h2>
            </div>
            {loading ? (
              <p className="sp-settings-inline-status">Loading services…</p>
            ) : (
              <div className="sp-settings-editor-bridge">
                <ServicesEditor
                  layout="fields"
                  services={services}
                  busy={saving}
                  error={error}
                  onChange={setServices}
                  onSubmit={() => undefined}
                  onBack={() => undefined}
                  subtitle={null}
                />
              </div>
            )}
          </section>
        </div>

        <div className="sp-profile-edit-actions sp-profile-edit-actions-import">
          <button
            type="button"
            className="sp-btn sp-btn-ghost"
            disabled={saving || loading}
            onClick={() => setImportSheetOpen(true)}
          >
            Import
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
      <ServicesImportSheet
        open={importSheetOpen}
        onClose={() => setImportSheetOpen(false)}
      />
    </>
  );
}
