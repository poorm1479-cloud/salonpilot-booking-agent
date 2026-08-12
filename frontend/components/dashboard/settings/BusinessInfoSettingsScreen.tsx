"use client";

import { ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import {
  extractZipFromAddress,
  notifyTenantTimezoneChange,
} from "@/lib/address-timezone";
import { syncTenantBookSlugFromBrandName } from "@/lib/book-link-slug";
import {
  fetchIanaTimezones,
  resolveTimezoneFromZip,
  SignupApiError,
} from "@/lib/http/signup";
import {
  getTenantBusinessInfo,
  updateTenantBusinessInfo,
} from "@/lib/supabase/ensure-tenant";
import { getSupabase } from "@/lib/supabase/client";

import "@/components/auth/auth.css";

const ZIP_TIMEZONE_DEBOUNCE_MS = 450;

export function BusinessInfoSettingsScreen() {
  const router = useRouter();
  const { tenantId: bootTenantId, session } = useDashboard();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(bootTenantId);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [zipCode, setZipCode] = useState("");
  const [phone, setPhone] = useState("");
  const [website, setWebsite] = useState("");
  const [timezone, setTimezone] = useState("");
  const [ianaTimezones, setIanaTimezones] = useState<string[]>([]);
  const [autoResolvedTimezone, setAutoResolvedTimezone] = useState<string | null>(
    null,
  );
  const [timezoneResolveBusy, setTimezoneResolveBusy] = useState(false);
  const [timezoneResolveError, setTimezoneResolveError] = useState<string | null>(
    null,
  );
  const [savedName, setSavedName] = useState("");
  const lastResolvedZipRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void fetchIanaTimezones()
      .then((zones) => {
        if (!cancelled) {
          setIanaTimezones(zones);
        }
      })
      .catch(() => {
        // Select still works with the current timezone value.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const supabase = getSupabase();
        if (!supabase) {
          throw new SignupApiError("Supabase is not configured.");
        }
        const nextTenantId = bootTenantId;
        if (!nextTenantId) {
          throw new SignupApiError("No salon found for this account.");
        }
        const info = await getTenantBusinessInfo(supabase, nextTenantId);
        if (cancelled) {
          return;
        }
        setTenantId(nextTenantId);
        setName(info.name);
        setSavedName(info.name);
        setAddress(info.address);
        setPhone(info.business_phone ?? "");
        setWebsite(info.website ?? "");
        setTimezone(info.timezone);
        const zip = extractZipFromAddress(info.address) ?? "";
        setZipCode(zip);
        lastResolvedZipRef.current = zip || null;
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not load business info.",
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
  }, [bootTenantId]);

  useEffect(() => {
    if (loading) {
      return;
    }

    const zip = zipCode.trim();
    if (zip.length < 5) {
      setTimezoneResolveBusy(false);
      setTimezoneResolveError(null);
      setAutoResolvedTimezone(null);
      if (zip.length === 0) {
        lastResolvedZipRef.current = null;
      }
      return;
    }

    if (zip === lastResolvedZipRef.current) {
      return;
    }

    const timer = window.setTimeout(() => {
      void (async () => {
        setTimezoneResolveBusy(true);
        setTimezoneResolveError(null);
        try {
          const resolved = await resolveTimezoneFromZip(zip);
          lastResolvedZipRef.current = zip;
          setAutoResolvedTimezone(resolved);
          setTimezone(resolved);
        } catch (err) {
          lastResolvedZipRef.current = null;
          setAutoResolvedTimezone(null);
          setTimezoneResolveError(
            err instanceof SignupApiError
              ? err.message
              : "Could not detect timezone from zip code.",
          );
        } finally {
          setTimezoneResolveBusy(false);
        }
      })();
    }, ZIP_TIMEZONE_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [zipCode, loading]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!tenantId) {
      return;
    }

    const supabase = getSupabase();
    if (!supabase) {
      setError("Supabase is not configured.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await updateTenantBusinessInfo(supabase, tenantId, {
        name,
        address,
        zipCode,
        timezone,
        businessPhone: phone,
        website,
      });
      notifyTenantTimezoneChange(timezone);
      const trimmedName = name.trim();
      if (
        trimmedName &&
        trimmedName !== savedName.trim() &&
        session.access_token
      ) {
        await syncTenantBookSlugFromBrandName(
          tenantId,
          session.access_token,
          trimmedName,
        );
        setSavedName(trimmedName);
      }
      router.push("/dashboard/settings/salon");
    } catch (err) {
      setError(
        err instanceof SignupApiError
          ? err.message
          : "Could not save business info.",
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
            onClick={() => router.push("/dashboard/settings/salon")}
          >
            <ChevronLeft size={22} strokeWidth={2} aria-hidden />
            Your Salon
          </button>
        </header>

        <header className="sp-page-header">
          <h1>Business info</h1>
        </header>
      </div>

      <div className="sp-settings-scroll">
        <section className="sp-settings-block">
          <div className="sp-settings-block-head">
            <h2>Salon details</h2>
          </div>
          {loading ? (
            <p className="sp-settings-inline-status">Loading business info…</p>
          ) : (
            <div className="sp-profile-fields">
              <label className="sp-field">
                <span>Business name</span>
                <input
                  name="name"
                  autoComplete="organization"
                  placeholder="e.g. Studio Lauren"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                  disabled={saving}
                />
              </label>

              <label className="sp-field">
                <span>Address</span>
                <input
                  name="address"
                  autoComplete="street-address"
                  placeholder="123 Main St, City, State"
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  required
                  disabled={saving}
                />
              </label>

              <label className="sp-field">
                <span>Zip code</span>
                <input
                  name="zipCode"
                  autoComplete="postal-code"
                  inputMode="numeric"
                  placeholder="e.g. 90210"
                  value={zipCode}
                  onChange={(event) => setZipCode(event.target.value)}
                  required
                  disabled={saving}
                />
              </label>

              <label className="sp-field">
                <span>Timezone</span>
                <select
                  name="timezone"
                  value={timezone}
                  disabled={saving || ianaTimezones.length === 0}
                  required
                  onChange={(event) => {
                    setTimezone(event.target.value);
                  }}
                >
                  <option value="" disabled>
                    {autoResolvedTimezone
                      ? "Select timezone…"
                      : "Enter zip code to detect…"}
                  </option>
                  {(ianaTimezones.length > 0
                    ? ianaTimezones
                    : timezone
                      ? [timezone]
                      : []
                  ).map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                      {tz === autoResolvedTimezone ? " (detected)" : ""}
                    </option>
                  ))}
                </select>
                {timezoneResolveBusy ? (
                  <span className="sp-field-hint">
                    Detecting timezone from zip code…
                  </span>
                ) : null}
                {!timezoneResolveBusy && autoResolvedTimezone ? (
                  <span className="sp-field-hint">
                    Detected from zip: {autoResolvedTimezone}
                  </span>
                ) : null}
                {!timezoneResolveBusy &&
                !autoResolvedTimezone &&
                zipCode.trim().length < 5 ? (
                  <span className="sp-field-hint">
                    Enter your zip code to auto-detect timezone.
                  </span>
                ) : null}
                {timezoneResolveError ? (
                  <span className="sp-field-error">{timezoneResolveError}</span>
                ) : null}
              </label>

              <label className="sp-field">
                <span>Phone</span>
                <input
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  placeholder="(555) 123-4567"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  disabled={saving}
                />
              </label>

              <label className="sp-field">
                <span>Website</span>
                <input
                  name="website"
                  type="text"
                  autoComplete="url"
                  inputMode="url"
                  placeholder="https://your-salon.com"
                  value={website}
                  onChange={(event) => setWebsite(event.target.value)}
                  disabled={saving}
                />
              </label>

              {error ? <p className="sp-field-error">{error}</p> : null}
            </div>
          )}
        </section>
      </div>

      <div className="sp-profile-edit-actions">
        <button
          type="button"
          className="sp-btn sp-btn-ghost"
          disabled={saving || loading}
          onClick={() => router.push("/dashboard/settings/salon")}
        >
          Cancel
        </button>
        <button
          type="submit"
          className="sp-btn sp-btn-primary"
          disabled={
            saving ||
            loading ||
            !tenantId ||
            !name.trim() ||
            !address.trim() ||
            !zipCode.trim() ||
            !timezone.trim()
          }
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </form>
  );
}
