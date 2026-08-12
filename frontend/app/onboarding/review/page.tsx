"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";

import { getSupabase } from "@/lib/supabase/client";
import {
  bulkReplaceServices,
  enrichOnboardingStream,
  SignupApiError,
  updateBusinessHours,
  type EnrichProgressEvent,
  type ServiceCatalogItem,
  type ServiceCreate,
} from "@/lib/http/signup";
import { PriceUnit, ServiceSource, ServiceType } from "@shared/services";
import { getStoredTenantId } from "@/lib/tenant-storage";

type EditableService = {
  key: string;
  name: string;
  category: string;
  price_min: string;
  price_max: string;
  duration_min: string;
  requires_consultation: boolean;
  price_unit: ServiceCatalogItem["price_unit"];
  service_type: ServiceCatalogItem["service_type"];
  source: ServiceSource.manual | ServiceSource.ai_extracted;
  isNew: boolean;
};

type DayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

type DayHoursRow = {
  closed: boolean;
  open: string;
  close: string;
};

const DAY_LABELS: { key: DayKey; label: string }[] = [
  { key: "mon", label: "Mon" },
  { key: "tue", label: "Tue" },
  { key: "wed", label: "Wed" },
  { key: "thu", label: "Thu" },
  { key: "fri", label: "Fri" },
  { key: "sat", label: "Sat" },
  { key: "sun", label: "Sun" },
];

function defaultHours(): Record<DayKey, DayHoursRow> {
  return {
    mon: { closed: false, open: "09:00", close: "17:00" },
    tue: { closed: false, open: "09:00", close: "17:00" },
    wed: { closed: false, open: "09:00", close: "17:00" },
    thu: { closed: false, open: "09:00", close: "17:00" },
    fri: { closed: false, open: "09:00", close: "17:00" },
    sat: { closed: true, open: "10:00", close: "16:00" },
    sun: { closed: true, open: "10:00", close: "16:00" },
  };
}

function newKey(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function catalogToEditable(items: ServiceCatalogItem[]): EditableService[] {
  return items.map((item) => ({
    key: newKey(),
    name: item.name,
    category: item.category || "General",
    price_min: item.price_min != null ? String(item.price_min) : "",
    price_max: item.price_max != null ? String(item.price_max) : "",
    duration_min: item.duration_min != null ? String(item.duration_min) : "",
    requires_consultation: Boolean(item.requires_consultation),
    price_unit: item.price_unit ?? null,
    service_type: item.service_type,
    source: ServiceSource.ai_extracted,
    isNew: false,
  }));
}

function emptyService(): EditableService {
  return {
    key: newKey(),
    name: "",
    category: "General",
    price_min: "",
    price_max: "",
    duration_min: "",
    requires_consultation: false,
    price_unit: null,
    service_type: ServiceType.core,
    source: ServiceSource.manual,
    isNew: true,
  };
}

function parseOptionalNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

function inferPriceUnit(row: EditableService): ServiceCreate["price_unit"] {
  if (row.price_unit) {
    return row.price_unit;
  }
  if (row.requires_consultation) {
    return PriceUnit.consultation_required;
  }
  const min = parseOptionalNumber(row.price_min);
  const max = parseOptionalNumber(row.price_max);
  if (min != null && max != null && min !== max) {
    return PriceUnit.range;
  }
  if (min != null && max == null) {
    return PriceUnit.starting_at;
  }
  if (min != null && max != null && min === max) {
    return PriceUnit.fixed;
  }
  return null;
}

function toServiceCreate(row: EditableService): ServiceCreate {
  const duration = Number(row.duration_min);
  const priceMin = parseOptionalNumber(row.price_min);
  const priceMax = parseOptionalNumber(row.price_max);
  return {
    name: row.name.trim() || "Untitled",
    duration_minutes: duration,
    category: row.category.trim() || "General",
    // Dual-write deprecated price column to match backend service_catalog_item_to_service_create.
    price: priceMin,
    price_min: priceMin,
    price_max: priceMax,
    price_unit: inferPriceUnit(row),
    service_type: row.service_type,
    requires_consultation: row.requires_consultation,
    included_items: null,
    source: row.source,
    is_active: true,
  };
}

function eventLogLine(event: EnrichProgressEvent): string {
  if (event.type === "stage") {
    return `[${event.stage}] ${event.status}: ${event.message ?? ""}`;
  }
  if (event.type === "fetch_page") {
    return `page ${event.index}/${event.total}: ${event.message ?? event.url ?? ""}`;
  }
  if (event.type === "result") {
    return "result received";
  }
  if (event.type === "error") {
    return `error: ${event.message ?? "unknown"}`;
  }
  return JSON.stringify(event);
}

export default function OnboardingReviewPage() {
  const supabase = getSupabase();
  const [session, setSession] = useState<Session | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(null);

  const [websiteUrl, setWebsiteUrl] = useState("");
  const [importBusy, setImportBusy] = useState(false);
  const [logLines, setLogLines] = useState<string[]>([]);
  const [importFailed, setImportFailed] = useState(false);
  const [showEditor, setShowEditor] = useState(false);

  const [services, setServices] = useState<EditableService[]>([]);
  const [hours, setHours] = useState<Record<DayKey, DayHoursRow>>(defaultHours);
  const [saveBusy, setSaveBusy] = useState(false);

  useEffect(() => {
    setTenantId(getStoredTenantId());
  }, []);

  useEffect(() => {
    if (!supabase) {
      return;
    }
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, [supabase]);

  const missingTenant = !tenantId;
  const missingAuth = !session?.access_token;

  const canSave = useMemo(
    () => Boolean(tenantId && session?.access_token && showEditor && !saveBusy),
    [tenantId, session?.access_token, showEditor, saveBusy],
  );

  async function handleImport() {
    const url = websiteUrl.trim();
    if (!url) {
      alert("Enter a website URL");
      return;
    }
    const token = session?.access_token;
    if (!token) {
      alert("Sign in to import from a website.");
      return;
    }

    setImportBusy(true);
    setImportFailed(false);
    setLogLines([]);
    setShowEditor(false);
    setServices([]);

    try {
      const result = await enrichOnboardingStream(
        {
          serpResult: {
            name: "Salon",
            formatted_address: "Unknown",
            lat: 0,
            lng: 0,
            website: url,
          },
          accessToken: token,
        },
        (event) => {
          setLogLines((prev) => [...prev, eventLogLine(event)]);
          if (event.type === "error") {
            setImportFailed(true);
          }
        },
      );

      const items = result?.service_catalog?.items ?? [];
      if (!result || items.length === 0) {
        setImportFailed(true);
        setServices([]);
      } else {
        setServices(catalogToEditable(items));
      }
      setShowEditor(true);
    } catch (err) {
      setImportFailed(true);
      setServices([]);
      setShowEditor(true);
      setLogLines((prev) => [
        ...prev,
        err instanceof SignupApiError ? err.message : "Import failed",
      ]);
    } finally {
      setImportBusy(false);
    }
  }

  function updateService(key: string, patch: Partial<EditableService>) {
    setServices((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  async function handleSave() {
    if (!tenantId || !session?.access_token) {
      alert("Sign in and create a tenant first");
      return;
    }
    if (services.length === 0) {
      alert("Add at least one service");
      return;
    }
    if (services.some((row) => !row.duration_min.trim())) {
      alert("Please fill in duration for every service");
      return;
    }

    const businessHours = Object.fromEntries(
      DAY_LABELS.map(({ key }) => {
        const day = hours[key];
        if (day.closed) {
          return [key, null];
        }
        return [key, { open: day.open, close: day.close }];
      }),
    );

    const payload = services.map(toServiceCreate);
    setSaveBusy(true);
    try {
      await updateBusinessHours(tenantId, session.access_token, businessHours);
      await bulkReplaceServices(tenantId, session.access_token, payload);
      alert("Saved. Onboarding is complete.");
    } catch (err) {
      alert(err instanceof SignupApiError ? err.message : "Save failed");
    } finally {
      setSaveBusy(false);
    }
  }

  if (missingTenant) {
    return (
      <main className="mx-auto max-w-3xl p-6 text-sm">
        <p>No onboarding tenant found. Please complete signup first.</p>
        <p className="mt-2">
          <Link className="underline" href="/signup-console">
            Go to signup console
          </Link>
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6 text-sm">
      <div>
        <h1 className="text-lg font-semibold">Onboarding review (E2E stub)</h1>
        <p className="mt-1 font-mono text-xs text-neutral-600">
          tenant_id: {tenantId}
        </p>
        {missingAuth ? (
          <p className="mt-2 text-amber-800">
            Sign in on{" "}
            <Link className="underline" href="/auth/login">
              /auth/login
            </Link>{" "}
            before saving.
          </p>
        ) : null}
      </div>

      <section className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-[280px] flex-1 flex-col gap-1">
          Website URL
          <input
            className="rounded border px-2 py-1"
            onChange={(e) => setWebsiteUrl(e.target.value)}
            placeholder="https://example-salon.com"
            type="url"
            value={websiteUrl}
          />
        </label>
        <button
          className="rounded bg-neutral-900 px-3 py-1.5 text-white disabled:opacity-50"
          disabled={importBusy}
          onClick={() => void handleImport()}
          type="button"
        >
          {importBusy ? "Fetching…" : "Import"}
        </button>
      </section>

      {logLines.length > 0 ? (
        <ul className="max-h-40 overflow-y-auto border border-neutral-200 bg-neutral-50 p-2 font-mono text-xs">
          {logLines.map((line, index) => (
            <li key={`${index}-${line.slice(0, 24)}`}>{line}</li>
          ))}
        </ul>
      ) : null}

      {importFailed ? (
        <p>
          Couldn&apos;t import automatically — enter services manually below.
        </p>
      ) : null}

      {showEditor ? (
        <>
          <section className="space-y-2">
            <h2 className="font-medium">Services</h2>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse border text-left">
                <thead>
                  <tr className="bg-neutral-100">
                    <th className="border px-2 py-1">Name</th>
                    <th className="border px-2 py-1">Category</th>
                    <th className="border px-2 py-1">price_min</th>
                    <th className="border px-2 py-1">price_max</th>
                    <th className="border px-2 py-1">duration_min</th>
                    <th className="border px-2 py-1">consultation</th>
                    <th className="border px-2 py-1" />
                  </tr>
                </thead>
                <tbody>
                  {services.map((row) => (
                    <tr key={row.key}>
                      <td className="border px-2 py-1">
                        {row.isNew ? (
                          <input
                            className="w-full border px-1"
                            onChange={(e) =>
                              updateService(row.key, { name: e.target.value })
                            }
                            value={row.name}
                          />
                        ) : (
                          row.name
                        )}
                      </td>
                      <td className="border px-2 py-1">
                        {row.isNew ? (
                          <input
                            className="w-full border px-1"
                            onChange={(e) =>
                              updateService(row.key, {
                                category: e.target.value,
                              })
                            }
                            value={row.category}
                          />
                        ) : (
                          row.category
                        )}
                      </td>
                      <td className="border px-2 py-1">
                        <input
                          className="w-20 border px-1"
                          onChange={(e) =>
                            updateService(row.key, {
                              price_min: e.target.value,
                            })
                          }
                          type="number"
                          value={row.price_min}
                        />
                      </td>
                      <td className="border px-2 py-1">
                        <input
                          className="w-20 border px-1"
                          onChange={(e) =>
                            updateService(row.key, {
                              price_max: e.target.value,
                            })
                          }
                          type="number"
                          value={row.price_max}
                        />
                      </td>
                      <td className="border px-2 py-1">
                        <input
                          className={
                            row.duration_min.trim()
                              ? "w-20 border px-1"
                              : "w-20 border border-red-500 px-1"
                          }
                          onChange={(e) =>
                            updateService(row.key, {
                              duration_min: e.target.value,
                            })
                          }
                          type="number"
                          value={row.duration_min}
                        />
                      </td>
                      <td className="border px-2 py-1 text-center">
                        <input
                          checked={row.requires_consultation}
                          onChange={(e) =>
                            updateService(row.key, {
                              requires_consultation: e.target.checked,
                            })
                          }
                          type="checkbox"
                        />
                      </td>
                      <td className="border px-2 py-1">
                        <button
                          className="underline"
                          onClick={() =>
                            setServices((prev) =>
                              prev.filter((s) => s.key !== row.key),
                            )
                          }
                          type="button"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              className="rounded border px-3 py-1"
              onClick={() => setServices((prev) => [...prev, emptyService()])}
              type="button"
            >
              Add service
            </button>
          </section>

          <section className="space-y-2">
            <h2 className="font-medium">Business hours</h2>
            <table className="border-collapse border text-left">
              <thead>
                <tr className="bg-neutral-100">
                  <th className="border px-2 py-1">Day</th>
                  <th className="border px-2 py-1">Closed</th>
                  <th className="border px-2 py-1">Open</th>
                  <th className="border px-2 py-1">Close</th>
                </tr>
              </thead>
              <tbody>
                {DAY_LABELS.map(({ key, label }) => {
                  const day = hours[key];
                  return (
                    <tr key={key}>
                      <td className="border px-2 py-1">{label}</td>
                      <td className="border px-2 py-1 text-center">
                        <input
                          checked={day.closed}
                          onChange={(e) =>
                            setHours((prev) => ({
                              ...prev,
                              [key]: { ...prev[key], closed: e.target.checked },
                            }))
                          }
                          type="checkbox"
                        />
                      </td>
                      <td className="border px-2 py-1">
                        <input
                          disabled={day.closed}
                          onChange={(e) =>
                            setHours((prev) => ({
                              ...prev,
                              [key]: { ...prev[key], open: e.target.value },
                            }))
                          }
                          type="time"
                          value={day.open}
                        />
                      </td>
                      <td className="border px-2 py-1">
                        <input
                          disabled={day.closed}
                          onChange={(e) =>
                            setHours((prev) => ({
                              ...prev,
                              [key]: { ...prev[key], close: e.target.value },
                            }))
                          }
                          type="time"
                          value={day.close}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          <button
            className="rounded bg-neutral-900 px-4 py-2 text-white disabled:opacity-50"
            disabled={!canSave}
            onClick={() => void handleSave()}
            type="button"
          >
            {saveBusy ? "Saving…" : "Confirm and save"}
          </button>
        </>
      ) : null}
    </main>
  );
}
