"use client";

import { ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { ColorModeToggle } from "@/components/dashboard/shell/ColorModeToggle";
import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import {
  ProfileApiError,
  updateMyProfile,
} from "@/lib/profile-api";
import { getSupabase } from "@/lib/supabase";
import {
  APPEARANCE_CHANGE_EVENT,
  COLOR_MODES,
  DEFAULT_COLOR_MODE,
  DEFAULT_THEME,
  THEMES,
  applyColorMode,
  applyTheme,
  getStoredColorMode,
  getStoredTheme,
  type ColorMode,
  type ThemeId,
} from "@/lib/theme";

export function ProfileEditScreen() {
  const router = useRouter();
  const supabase = getSupabase();
  const { displayName, profile, session, refreshProfile } = useDashboard();
  const email = session.user.email ?? null;

  const [displayNameValue, setDisplayNameValue] = useState(
    () => profile.display_name?.trim() || displayName,
  );
  const [username, setUsername] = useState(
    () => profile.username?.trim() || "",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [themeId, setThemeId] = useState<ThemeId>(DEFAULT_THEME);
  const [colorMode, setColorMode] = useState<ColorMode>(DEFAULT_COLOR_MODE);

  useEffect(() => {
    setDisplayNameValue(profile.display_name?.trim() || displayName);
    setUsername(profile.username?.trim() || "");
  }, [displayName, profile.display_name, profile.username]);

  useEffect(() => {
    const sync = () => {
      setThemeId(getStoredTheme());
      setColorMode(getStoredColorMode());
    };
    sync();
    window.addEventListener(APPEARANCE_CHANGE_EVENT, sync);
    return () => window.removeEventListener(APPEARANCE_CHANGE_EVENT, sync);
  }, []);

  function handleThemeChange(next: ThemeId) {
    setThemeId(applyTheme(next));
  }

  function handleColorModeChange(next: ColorMode) {
    setColorMode(applyColorMode(next));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) {
      setError("Supabase is not configured.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updateMyProfile(supabase, session.user.id, {
        display_name: displayNameValue.trim(),
        username: username.trim() || null,
      });
      await refreshProfile();
      router.push("/dashboard/settings");
    } catch (err) {
      setError(
        err instanceof ProfileApiError
          ? err.message
          : "Could not save profile.",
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
          <h1>Edit profile</h1>
        </header>
      </div>

      <div className="sp-settings-scroll">
        <section className="sp-settings-block">
          <div className="sp-settings-block-head">
            <h2>Profile</h2>
          </div>
          <div className="sp-profile-fields">
            <label className="sp-field">
              <span>Display name</span>
              <input
                name="display_name"
                autoComplete="name"
                placeholder="Your name"
                value={displayNameValue}
                onChange={(event) => setDisplayNameValue(event.target.value)}
                required
                disabled={saving}
              />
            </label>

            <label className="sp-field">
              <span>Username</span>
              <input
                name="username"
                autoComplete="username"
                placeholder="optional"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                disabled={saving}
              />
            </label>

            {email ? (
              <label className="sp-field">
                <span>Email</span>
                <input
                  name="email"
                  type="email"
                  value={email}
                  disabled
                  readOnly
                />
              </label>
            ) : null}

            {error ? <p className="sp-field-error">{error}</p> : null}
          </div>
        </section>

        <section className="sp-settings-block">
          <div className="sp-settings-theme">
            <div className="sp-settings-theme-head">
              <h2>Appearance</h2>
              <p>Light / dark mode and brand colors</p>
            </div>

            <div
              className="sp-settings-mode-switch"
              role="radiogroup"
              aria-label="Color mode"
            >
              {COLOR_MODES.map((mode) => {
                const selected = mode.id === colorMode;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={
                      selected
                        ? "sp-settings-mode-btn is-selected"
                        : "sp-settings-mode-btn"
                    }
                    onClick={() => handleColorModeChange(mode.id)}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>

            <div className="sp-settings-theme-subhead">Color theme</div>
            <div
              className="sp-settings-theme-grid"
              role="radiogroup"
              aria-label="Color theme"
            >
              {THEMES.map((theme) => {
                const selected = theme.id === themeId;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={
                      selected
                        ? "sp-settings-theme-card is-selected"
                        : "sp-settings-theme-card"
                    }
                    onClick={() => handleThemeChange(theme.id)}
                  >
                    <span className="sp-settings-theme-swatches" aria-hidden>
                      <i style={{ background: theme.swatches.primary }} />
                      <i style={{ background: theme.swatches.accent }} />
                      <i style={{ background: theme.swatches.bg }} />
                    </span>
                    <span className="sp-settings-theme-copy">
                      <span className="sp-settings-theme-label">
                        {theme.label}
                      </span>
                      <span className="sp-settings-theme-desc">
                        {theme.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      <div className="sp-profile-edit-actions">
        <button
          type="button"
          className="sp-btn sp-btn-ghost"
          disabled={saving}
          onClick={() => router.push("/dashboard/settings")}
        >
          Cancel
        </button>
        <button
          type="submit"
          className="sp-btn sp-btn-primary"
          disabled={saving || !displayNameValue.trim()}
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </form>
  );
}
