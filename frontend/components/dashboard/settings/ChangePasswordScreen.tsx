"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { SettingsCategoryLayout } from "@/components/dashboard/settings/SettingsCategoryLayout";
import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import { getSupabase } from "@/lib/supabase/client";

const MIN_PASSWORD_LENGTH = 8;

export function ChangePasswordScreen() {
  const router = useRouter();
  const supabase = getSupabase();
  const { session } = useDashboard();
  const email = session.user.email ?? "";

  const [currentPassword, setCurrentPassword] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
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

    if (!email) {
      setError("Your account does not have an email address for password verification.");
      return;
    }

    if (!currentPassword) {
      setError("Enter your current password.");
      return;
    }

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    if (password === currentPassword) {
      setError("New password must be different from your current password.");
      return;
    }

    setSaving(true);
    try {
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email,
        password: currentPassword,
      });
      if (verifyError) {
        setError("Current password is incorrect.");
        return;
      }

      const { error: updateError } = await supabase.auth.updateUser({
        password,
      });
      if (updateError) {
        setError(updateError.message);
        return;
      }
      setInfo("Password updated.");
      setCurrentPassword("");
      setPassword("");
      setConfirmPassword("");
      window.setTimeout(() => {
        router.push("/dashboard/settings/profile");
      }, 800);
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsCategoryLayout
      title="Change password"
      backHref="/dashboard/settings/profile"
      backLabel="Edit profile"
    >
      <form onSubmit={handleSubmit}>
        <section className="sp-settings-block">
          <div className="sp-profile-edit-card">
            <label className="sp-field sp-field-inline">
              <span>Current password</span>
              <input
                name="current_password"
                type="password"
                autoComplete="current-password"
                placeholder="Enter current password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                required
                disabled={saving}
              />
            </label>

            <label className="sp-field sp-field-inline">
              <span>New password</span>
              <input
                name="password"
                type="password"
                autoComplete="new-password"
                placeholder="At least 8 characters"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                minLength={MIN_PASSWORD_LENGTH}
                disabled={saving}
              />
            </label>

            <label className="sp-field sp-field-inline">
              <span>Confirm password</span>
              <input
                name="confirm_password"
                type="password"
                autoComplete="new-password"
                placeholder="Re-enter password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
                minLength={MIN_PASSWORD_LENGTH}
                disabled={saving}
              />
            </label>

            {error ? <p className="sp-field-error">{error}</p> : null}
            {info ? <p className="sp-field-info">{info}</p> : null}

            <button
              type="submit"
              className="sp-btn sp-btn-primary sp-profile-edit-card-submit"
              disabled={
                saving || !currentPassword || !password || !confirmPassword
              }
            >
              {saving ? "Updating…" : "Update password"}
            </button>
          </div>
        </section>
      </form>
    </SettingsCategoryLayout>
  );
}
