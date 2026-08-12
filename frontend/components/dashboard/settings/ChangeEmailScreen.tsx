"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { SettingsCategoryLayout } from "@/components/dashboard/settings/SettingsCategoryLayout";
import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import { getSupabase } from "@/lib/supabase/client";

export function ChangeEmailScreen() {
  const router = useRouter();
  const supabase = getSupabase();
  const { session } = useDashboard();
  const currentEmail = session.user.email ?? "";

  const [email, setEmail] = useState(currentEmail);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setInfo(null);

    if (!supabase) {
      setError("Supabase is not configured.");
      return;
    }

    const nextEmail = email.trim();
    if (!nextEmail) {
      setError("Email is required.");
      return;
    }

    if (nextEmail === currentEmail) {
      setError("Enter a different email address.");
      return;
    }

    setSaving(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({
        email: nextEmail,
      });
      if (updateError) {
        setError(updateError.message);
        return;
      }
      setInfo(
        "Check your inbox to confirm the new email. Your current email stays active until you confirm.",
      );
      window.setTimeout(() => {
        router.push("/dashboard/settings/profile");
      }, 2400);
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsCategoryLayout
      title="Change email"
      backHref="/dashboard/settings/profile"
      backLabel="Edit profile"
    >
      <form onSubmit={handleSubmit}>
        <section className="sp-settings-block">
          <div className="sp-profile-edit-card">
            <p className="sp-profile-edit-card-desc">
              We&apos;ll send a confirmation link to your new address. Your
              current email stays active until you confirm.
            </p>

            <label className="sp-field sp-field-inline">
              <span>New email</span>
              <input
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                disabled={saving}
              />
            </label>

            {error ? <p className="sp-field-error">{error}</p> : null}
            {info ? <p className="sp-field-info">{info}</p> : null}

            <button
              type="submit"
              className="sp-btn sp-btn-primary sp-profile-edit-card-submit"
              disabled={saving || !email.trim()}
            >
              {saving ? "Sending…" : "Send confirmation"}
            </button>
          </div>
        </section>
      </form>
    </SettingsCategoryLayout>
  );
}
