"use client";

import { ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { ColorModeToggle } from "@/components/dashboard/shell/ColorModeToggle";
import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import {
  findExistingTenantId,
  getTenantBusinessInfo,
  updateTenantBusinessInfo,
} from "@/lib/ensure-tenant";
import { SignupApiError } from "@/lib/signup-api";
import { getSupabase } from "@/lib/supabase";

import "@/components/auth/auth.css";

export function BusinessInfoSettingsScreen() {
  const router = useRouter();
  const { session } = useDashboard();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [website, setWebsite] = useState("");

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
        const nextTenantId = await findExistingTenantId(
          supabase,
          session.user.id,
        );
        if (!nextTenantId) {
          throw new SignupApiError("No salon found for this account.");
        }
        const info = await getTenantBusinessInfo(supabase, nextTenantId);
        if (cancelled) {
          return;
        }
        setTenantId(nextTenantId);
        setName(info.name);
        setAddress(info.address);
        setPhone(info.business_phone ?? "");
        setWebsite(info.website ?? "");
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
  }, [session.user.id]);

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
        businessPhone: phone,
        website,
      });
      router.push("/dashboard/settings");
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
            onClick={() => router.push("/dashboard/settings")}
          >
            <ChevronLeft size={22} strokeWidth={2} aria-hidden />
            Settings
          </button>
          <ColorModeToggle />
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
          onClick={() => router.push("/dashboard/settings")}
        >
          Cancel
        </button>
        <button
          type="submit"
          className="sp-btn sp-btn-primary"
          disabled={saving || loading || !tenantId || !name.trim() || !address.trim()}
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </form>
  );
}
