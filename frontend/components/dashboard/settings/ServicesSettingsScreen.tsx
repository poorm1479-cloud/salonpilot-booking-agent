"use client";

import { ChevronLeft, LayoutGrid, List } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  PriceUnit,
  ServiceSource,
  ServiceType,
  type ServiceOut,
  type ServiceTone,
} from "@shared/services";

import {
  ServicesEditor,
  type ServicesViewMode,
} from "@/components/onboarding/ServicesEditor";
import { ServicesImportSheet } from "@/components/onboarding/ServicesImportSheet";
import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import {
  emptyService,
  serviceRowsToEditable,
  toServiceCreate,
  validateEditableServices,
  type EditableService,
} from "@/lib/onboarding-services";
import {
  bulkReplaceServices,
  listTenantServices,
  SignupApiError,
} from "@/lib/http/signup";
import { getSupabase } from "@/lib/supabase/client";
import { uploadServiceImage } from "@/lib/supabase/service-images";

import "@/components/auth/auth.css";
import "@/components/onboarding/onboarding-screen.css";

const VIEW_MODE_STORAGE_KEY = "services-settings-view";

function readStoredViewMode(): ServicesViewMode {
  if (typeof window === "undefined") {
    return "list";
  }
  const stored = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
  return stored === "icons" ? "icons" : "list";
}

function coerceServiceRows(rows: ServiceOut[]): EditableService[] {
  const active = rows.filter((row) => row.is_active !== false);
  return serviceRowsToEditable(
    active.map((row) => ({
      id: row.id,
      name: row.name,
      category: row.category,
      tone: row.tone as ServiceTone | null,
      image_url: row.image_url,
      image_urls: row.image_urls,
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
  const { session, tenantId: bootTenantId } = useDashboard();
  const supabase = getSupabase();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(bootTenantId);
  const [amenities, setAmenities] = useState<string[]>([]);
  const [services, setServices] = useState<EditableService[]>([emptyService()]);
  const [importSheetOpen, setImportSheetOpen] = useState(false);
  const [viewMode, setViewMode] = useState<ServicesViewMode>("list");

  useEffect(() => {
    setViewMode(readStoredViewMode());
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const nextTenantId = bootTenantId;
        if (!nextTenantId) {
          throw new SignupApiError("No salon found for this account.");
        }
        const result = await listTenantServices(
          nextTenantId,
          session.access_token,
        );
        if (cancelled) {
          return;
        }
        setTenantId(nextTenantId);
        setAmenities(result.amenities);
        const coerced = coerceServiceRows(result.services);
        setServices(coerced.length > 0 ? coerced : [emptyService()]);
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
  }, [bootTenantId, session.access_token]);

  const handleUploadImage = useCallback(
    async (file: File, serviceKey: string) => {
      if (!supabase || !tenantId) {
        throw new Error("Upload is not available right now.");
      }
      return uploadServiceImage(supabase, tenantId, serviceKey, file);
    },
    [supabase, tenantId],
  );

  function handleViewModeChange(next: ServicesViewMode) {
    setViewMode(next);
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, next);
  }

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
      router.push("/dashboard/settings/salon");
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
              onClick={() => router.push("/dashboard/settings/salon")}
            >
              <ChevronLeft size={22} strokeWidth={2} aria-hidden />
              Your Salon
            </button>
          </header>
          <div className="sp-services-toolbar">
            <h2 className="sp-services-toolbar-label">Service menu</h2>
            <div
              className="sp-services-view-toggle"
              role="group"
              aria-label="Service view"
            >
              <button
                type="button"
                className={
                  viewMode === "list"
                    ? "sp-services-view-btn is-active"
                    : "sp-services-view-btn"
                }
                aria-label="List view"
                aria-pressed={viewMode === "list"}
                disabled={loading}
                onClick={() => handleViewModeChange("list")}
              >
                <List size={16} strokeWidth={2} aria-hidden />
              </button>
              <button
                type="button"
                className={
                  viewMode === "icons"
                    ? "sp-services-view-btn is-active"
                    : "sp-services-view-btn"
                }
                aria-label="Icon view"
                aria-pressed={viewMode === "icons"}
                disabled={loading}
                onClick={() => handleViewModeChange("icons")}
              >
                <LayoutGrid size={16} strokeWidth={2} aria-hidden />
              </button>
            </div>
          </div>
        </div>

        <div className="sp-settings-scroll">
          <section className="sp-settings-block">
            {loading ? (
              <p className="sp-settings-inline-status">Loading services…</p>
            ) : (
              <div className="sp-settings-editor-bridge">
                <ServicesEditor
                  layout="fields"
                  viewMode={viewMode}
                  services={services}
                  busy={saving}
                  error={error}
                  onChange={setServices}
                  onSubmit={() => undefined}
                  onBack={() => undefined}
                  onUploadImage={tenantId ? handleUploadImage : undefined}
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
