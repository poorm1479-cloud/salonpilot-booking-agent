"use client";

import { Camera, ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from "react";

import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import { SignupApiError } from "@/lib/http/signup";
import {
  ProfileApiError,
  updateMyProfile,
} from "@/lib/supabase/profile";
import {
  ProfileAssetUploadError,
  deleteProfileAvatar,
  uploadProfileAvatar,
  uploadTenantLogo,
} from "@/lib/supabase/profile-assets";
import {
  getTenantBusinessInfo,
  updateTenantLogo,
} from "@/lib/supabase/ensure-tenant";
import { getSupabase } from "@/lib/supabase/client";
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
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const displayNameInputRef = useRef<HTMLInputElement>(null);
  const {
    displayName,
    profile,
    session,
    tenantId,
    refreshProfile,
  } = useDashboard();
  const email = session.user.email ?? null;

  const [displayNameValue, setDisplayNameValue] = useState(
    () => profile.display_name?.trim() || displayName,
  );
  const [avatarUrl, setAvatarUrl] = useState<string | null>(
    profile.avatar_url ?? null,
  );
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [loadingLogoMeta, setLoadingLogoMeta] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [removingAvatar, setRemovingAvatar] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savedDisplayNameRef = useRef(
    profile.display_name?.trim() || displayName,
  );
  const savedAvatarUrlRef = useRef<string | null>(profile.avatar_url ?? null);
  const savedLogoUrlRef = useRef<string | null>(null);
  const [themeId, setThemeId] = useState<ThemeId>(DEFAULT_THEME);
  const [colorMode, setColorMode] = useState<ColorMode>(DEFAULT_COLOR_MODE);
  const [editingDisplayName, setEditingDisplayName] = useState(false);

  useEffect(() => {
    setDisplayNameValue(profile.display_name?.trim() || displayName);
    setAvatarUrl(profile.avatar_url ?? null);
    savedDisplayNameRef.current = profile.display_name?.trim() || displayName;
    savedAvatarUrlRef.current = profile.avatar_url ?? null;
  }, [displayName, profile.avatar_url, profile.display_name]);

  useEffect(() => {
    let cancelled = false;

    async function loadLogo() {
      if (!supabase || !tenantId) {
        setLoadingLogoMeta(false);
        return;
      }
      setLoadingLogoMeta(true);
      try {
        const info = await getTenantBusinessInfo(supabase, tenantId);
        if (cancelled) {
          return;
        }
        setLogoUrl(info.logo_url);
        savedLogoUrlRef.current = info.logo_url;
      } catch {
        if (!cancelled) {
          setLogoUrl(null);
        }
      } finally {
        if (!cancelled) {
          setLoadingLogoMeta(false);
        }
      }
    }

    void loadLogo();
    return () => {
      cancelled = true;
    };
  }, [supabase, tenantId]);

  useEffect(() => {
    const sync = () => {
      setThemeId(getStoredTheme());
      setColorMode(getStoredColorMode());
    };
    sync();
    window.addEventListener(APPEARANCE_CHANGE_EVENT, sync);
    return () => window.removeEventListener(APPEARANCE_CHANGE_EVENT, sync);
  }, []);

  useEffect(() => {
    if (!editingDisplayName) {
      return;
    }
    displayNameInputRef.current?.focus();
    displayNameInputRef.current?.select();
  }, [editingDisplayName]);

  function handleThemeChange(next: ThemeId) {
    setThemeId(applyTheme(next));
  }

  function handleColorModeChange(next: ColorMode) {
    setColorMode(applyColorMode(next));
  }

  const persistProfile = useCallback(async (overrides?: {
    displayName?: string;
    avatarUrl?: string | null;
    logoUrl?: string | null;
  }) => {
    if (!supabase || !tenantId || saving) {
      return;
    }

    const nextDisplayName = (overrides?.displayName ?? displayNameValue).trim();
    const nextAvatarUrl =
      overrides?.avatarUrl !== undefined ? overrides.avatarUrl : avatarUrl;
    const nextLogoUrl =
      overrides?.logoUrl !== undefined ? overrides.logoUrl : logoUrl;
    const profileChanged =
      nextDisplayName !== savedDisplayNameRef.current ||
      nextAvatarUrl !== savedAvatarUrlRef.current;
    const logoChanged = nextLogoUrl !== savedLogoUrlRef.current;

    if (!profileChanged && !logoChanged) {
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const tasks: Promise<unknown>[] = [];
      const displayNameToSave =
        nextDisplayName || savedDisplayNameRef.current;
      if (profileChanged && displayNameToSave) {
        tasks.push(
          updateMyProfile(supabase, session.user.id, {
            display_name: displayNameToSave,
            avatar_url: nextAvatarUrl,
          }),
        );
      }
      if (logoChanged) {
        tasks.push(updateTenantLogo(supabase, tenantId, nextLogoUrl));
      }
      if (tasks.length === 0) {
        return;
      }
      await Promise.all(tasks);
      if (profileChanged && displayNameToSave) {
        savedDisplayNameRef.current = displayNameToSave;
        savedAvatarUrlRef.current = nextAvatarUrl;
      }
      if (logoChanged) {
        savedLogoUrlRef.current = nextLogoUrl;
      }
      await refreshProfile();
    } catch (err) {
      setError(
        err instanceof ProfileApiError || err instanceof SignupApiError
          ? err.message
          : "Could not save profile.",
      );
    } finally {
      setSaving(false);
    }
  }, [
    avatarUrl,
    displayNameValue,
    logoUrl,
    refreshProfile,
    saving,
    session.user.id,
    supabase,
    tenantId,
  ]);

  async function handleDisplayNameBlur() {
    setEditingDisplayName(false);
    await persistProfile();
  }

  async function handleAvatarChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !supabase || !tenantId) {
      return;
    }
    setUploadingAvatar(true);
    setError(null);
    try {
      const url = await uploadProfileAvatar(
        supabase,
        tenantId,
        session.user.id,
        file,
      );
      setAvatarUrl(url);
      await persistProfile({ avatarUrl: url });
    } catch (err) {
      setError(
        err instanceof ProfileAssetUploadError
          ? err.message
          : "Could not upload photo.",
      );
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleAvatarDelete() {
    if (!supabase || !tenantId || !avatarUrl) {
      return;
    }
    setRemovingAvatar(true);
    setError(null);
    try {
      await deleteProfileAvatar(
        supabase,
        tenantId,
        session.user.id,
        avatarUrl,
      );
      setAvatarUrl(null);
      await persistProfile({ avatarUrl: null });
    } catch (err) {
      setError(
        err instanceof ProfileAssetUploadError
          ? err.message
          : "Could not remove photo.",
      );
    } finally {
      setRemovingAvatar(false);
    }
  }

  async function handleLogoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !supabase || !tenantId) {
      return;
    }
    setUploadingLogo(true);
    setError(null);
    try {
      const url = await uploadTenantLogo(supabase, tenantId, file);
      setLogoUrl(url);
      await persistProfile({ logoUrl: url });
    } catch (err) {
      setError(
        err instanceof ProfileAssetUploadError
          ? err.message
          : "Could not upload logo.",
      );
    } finally {
      setUploadingLogo(false);
    }
  }

  async function handleLogout() {
    if (supabase) {
      await supabase.auth.signOut();
    }
    router.replace("/auth/login");
  }

  const busy = saving || uploadingAvatar || removingAvatar || uploadingLogo;

  return (
    <div className="sp-screen sp-screen-settings sp-profile-edit">
      <div className="sp-settings-sticky">
        <header className="sp-detail-nav">
          <button
            type="button"
            className="sp-detail-back"
            onClick={() => router.push("/dashboard/settings")}
          >
            <ChevronLeft size={22} strokeWidth={2} aria-hidden />
            Edit profile
          </button>
        </header>
      </div>

      <div className="sp-settings-scroll">
        <div className="sp-profile-edit-hero sp-profile-edit-card">
          <div className="sp-profile-edit-avatar-col">
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="sr-only"
              disabled={busy || !tenantId}
              onChange={handleAvatarChange}
            />
            <button
              type="button"
              className="sp-profile-edit-avatar-btn"
              disabled={busy || !tenantId}
              onClick={() => avatarInputRef.current?.click()}
              aria-label="Change profile photo"
            >
              <span className="sp-profile-edit-avatar">
                {avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatarUrl} alt="" />
                ) : (
                  <Camera size={24} strokeWidth={1.5} aria-hidden />
                )}
              </span>
              <span className="sp-profile-edit-avatar-label">
                {uploadingAvatar
                  ? "Uploading…"
                  : removingAvatar
                    ? "Removing…"
                    : "Change"}
              </span>
            </button>
            {avatarUrl ? (
              <button
                type="button"
                className="sp-profile-edit-avatar-remove"
                disabled={busy || !tenantId}
                onClick={() => {
                  void handleAvatarDelete();
                }}
              >
                Remove photo
              </button>
            ) : null}
          </div>

          <div className="sp-profile-edit-details">
            <div className="sp-field sp-field-inline sp-profile-edit-hero-field">
              <span>Display name</span>
              <div className="sp-profile-edit-display-name">
                {editingDisplayName ? (
                  <input
                    ref={displayNameInputRef}
                    name="display_name"
                    autoComplete="name"
                    placeholder="Your name"
                    value={displayNameValue}
                    onChange={(event) =>
                      setDisplayNameValue(event.target.value)
                    }
                    disabled={busy}
                    onBlur={() => {
                      void handleDisplayNameBlur();
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void handleDisplayNameBlur();
                      }
                      if (event.key === "Escape") {
                        event.preventDefault();
                        setEditingDisplayName(false);
                      }
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className={
                      displayNameValue.trim()
                        ? "sp-profile-edit-display-name-btn"
                        : "sp-profile-edit-display-name-btn is-placeholder"
                    }
                    disabled={busy}
                    onClick={() => setEditingDisplayName(true)}
                  >
                    {displayNameValue.trim() || "Your name"}
                  </button>
                )}
              </div>
            </div>

            {email ? (
              <div className="sp-field sp-field-inline sp-profile-edit-hero-field sp-profile-edit-email-field">
                <span>Email</span>
                <div className="sp-profile-edit-email-inline">
                  <span className="sp-profile-edit-email">{email}</span>
                  <button
                    type="button"
                    className="sp-profile-edit-email-btn"
                    onClick={() =>
                      router.push("/dashboard/settings/profile/email")
                    }
                  >
                    Change
                  </button>
                </div>
              </div>
            ) : null}

            {error ? (
              <p className="sp-field-error sp-profile-edit-hero-error">{error}</p>
            ) : null}
          </div>
        </div>

        <section className="sp-settings-block">
          <div className="sp-settings-block-head">
            <h2>Brand logo</h2>
          </div>
          <div className="sp-profile-edit-card sp-profile-edit-logo-card">
            <p className="sp-profile-edit-card-desc">
              Shown on your booking page and client-facing links
            </p>
            <input
              ref={logoInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="sr-only"
              disabled={busy || !tenantId || loadingLogoMeta}
              onChange={handleLogoChange}
            />
            <button
              type="button"
              className="sp-profile-edit-logo-btn"
              disabled={busy || !tenantId || loadingLogoMeta}
              onClick={() => logoInputRef.current?.click()}
            >
              <span className="sp-profile-edit-logo-preview">
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoUrl} alt="" />
                ) : (
                  <Camera size={22} strokeWidth={1.5} aria-hidden />
                )}
              </span>
              <span className="sp-profile-edit-logo-copy">
                <strong>
                  {uploadingLogo ? "Uploading…" : logoUrl ? "Replace logo" : "Add logo"}
                </strong>
                <span>JPEG, PNG, WebP, or GIF · up to 2 MB</span>
              </span>
            </button>
          </div>
        </section>

        <section className="sp-settings-block">
          <div className="sp-settings-block-head">
            <h2>Appearance</h2>
          </div>
          <div className="sp-profile-edit-card sp-profile-edit-appearance">
            <div className="sp-profile-edit-appearance-row">
              <span className="sp-profile-edit-appearance-label">Mode</span>
              <div
                className="sp-settings-mode-switch sp-profile-edit-mode-switch"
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
            </div>

            <div className="sp-profile-edit-appearance-row sp-profile-edit-appearance-row-themes">
              <span className="sp-profile-edit-appearance-label">Theme</span>
              <div
                className="sp-profile-edit-theme-grid"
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
                      aria-label={theme.label}
                      title={theme.label}
                      className={
                        selected
                          ? "sp-profile-edit-theme-chip is-selected"
                          : "sp-profile-edit-theme-chip"
                      }
                      onClick={() => handleThemeChange(theme.id)}
                    >
                      <span className="sp-settings-theme-swatches" aria-hidden>
                        <i style={{ background: theme.swatches.primary }} />
                        <i style={{ background: theme.swatches.accent }} />
                        <i style={{ background: theme.swatches.bg }} />
                      </span>
                      <span className="sp-profile-edit-theme-chip-label">
                        {theme.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <section className="sp-settings-block sp-profile-edit-account">
          <div className="sp-settings-block-head">
            <h2>Account</h2>
          </div>
          <div className="sp-profile-edit-account-actions">
            <button
              type="button"
              className="sp-settings-account-btn"
              onClick={() => router.push("/dashboard/settings/profile/password")}
            >
              Change password
            </button>
            <button
              type="button"
              className="sp-settings-logout"
              onClick={() => {
                void handleLogout();
              }}
            >
              Log out
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
