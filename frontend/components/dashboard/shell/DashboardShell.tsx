"use client";

import dynamic from "next/dynamic";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";

import { AgentFab } from "@/components/dashboard/agent/AgentFab";
import { DashboardNav } from "@/components/dashboard/shell/DashboardNav";
import { findExistingTenantId } from "@/lib/supabase/ensure-tenant";
import { getTenantDashboardBoot } from "@/lib/supabase/bookings";
import { fetchMyProfile, type Profile } from "@/lib/supabase/profile";
import { planHasAiAssistant, planNavLabel } from "@/lib/pricing-plans";
import { getSupabase } from "@/lib/supabase/client";
import { TENANT_BRAND_CHANGE_EVENT } from "@/lib/book-link-slug";
import { TENANT_TIMEZONE_CHANGE_EVENT } from "@/lib/address-timezone";

import "@/components/dashboard/styles/dashboard.css";

const AgentChatPanel = dynamic(
  () =>
    import("@/components/dashboard/agent/AgentChatPanel").then((mod) => ({
      default: mod.AgentChatPanel,
    })),
  { ssr: false },
);

type DashboardContextValue = {
  profile: Profile;
  session: Session;
  tenantId: string | null;
  timezone: string;
  businessHours: Record<string, unknown> | null;
  displayName: string;
  initials: string;
  refreshProfile: () => Promise<void>;
};

const DashboardContext = createContext<DashboardContextValue | null>(null);

export function useDashboard() {
  const value = useContext(DashboardContext);
  if (!value) {
    throw new Error("useDashboard must be used within DashboardShell");
  }
  return value;
}

function nameFromProfile(profile: Profile, session: Session): string {
  if (profile.display_name?.trim()) {
    return profile.display_name.trim();
  }
  const email = session.user.email?.split("@")[0];
  if (email) {
    return email.charAt(0).toUpperCase() + email.slice(1);
  }
  return "there";
}

function provisionalName(session: Session): string {
  const email = session.user.email?.split("@")[0];
  if (email) {
    return email.charAt(0).toUpperCase() + email.slice(1);
  }
  return "there";
}

function initialsFromName(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0]!}${parts[1]![0]!}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "SP";
}

type DashboardShellProps = {
  children: ReactNode;
};

export function DashboardShell({ children }: DashboardShellProps) {
  const router = useRouter();
  const supabase = getSupabase();
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [timezone, setTimezone] = useState(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York",
  );
  const [businessHours, setBusinessHours] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [studioName, setStudioName] = useState<string | null>(null);
  const [agentOpen, setAgentOpen] = useState(false);
  const [ready, setReady] = useState(() => !supabase);

  useEffect(() => {
    if (!supabase) {
      setReady(true);
      return;
    }
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, [supabase]);

  useEffect(() => {
    if (!ready) {
      return;
    }
    if (!supabase || !session) {
      router.replace("/auth/login");
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        const [nextProfile, nextTenantId] = await Promise.all([
          fetchMyProfile(supabase, session),
          findExistingTenantId(supabase, session.user.id),
        ]);

        if (cancelled) {
          return;
        }

        if (nextProfile.onboarding_status !== "done") {
          router.replace("/onboarding");
          return;
        }

        if (nextTenantId) {
          try {
            const boot = await getTenantDashboardBoot(supabase, nextTenantId);
            if (cancelled) {
              return;
            }
            setTimezone(boot.timezone);
            setBusinessHours(boot.businessHours);
            if (boot.studioName) {
              setStudioName(boot.studioName);
            }
          } catch {
            // Keep browser TZ fallback if tenant boot fails.
          }
        }

        if (cancelled) {
          return;
        }

        setTenantId(nextTenantId);
        setProfile(nextProfile);
      } catch {
        if (!cancelled) {
          router.replace("/onboarding");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [ready, router, session, supabase]);

  useEffect(() => {
    function onTenantBrandChange(event: Event) {
      const detail = (event as CustomEvent<{ name?: string }>).detail;
      if (detail?.name?.trim()) {
        setStudioName(detail.name.trim());
      }
    }
    function onTenantTimezoneChange(event: Event) {
      const detail = (event as CustomEvent<{ timezone?: string }>).detail;
      if (detail?.timezone?.trim()) {
        setTimezone(detail.timezone.trim());
      }
    }
    window.addEventListener(TENANT_BRAND_CHANGE_EVENT, onTenantBrandChange);
    window.addEventListener(TENANT_TIMEZONE_CHANGE_EVENT, onTenantTimezoneChange);
    return () => {
      window.removeEventListener(TENANT_BRAND_CHANGE_EVENT, onTenantBrandChange);
      window.removeEventListener(
        TENANT_TIMEZONE_CHANGE_EVENT,
        onTenantTimezoneChange,
      );
    };
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!supabase || !session) {
      return;
    }
    const next = await fetchMyProfile(supabase, session);
    if (next.onboarding_status !== "done") {
      router.replace("/onboarding");
      return;
    }
    setProfile(next);
  }, [router, session, supabase]);

  const contextValue = useMemo(() => {
    if (!profile || !session) {
      return null;
    }
    const displayName = nameFromProfile(profile, session);
    return {
      profile,
      session,
      tenantId,
      timezone,
      businessHours,
      displayName,
      initials: initialsFromName(displayName),
      refreshProfile,
    };
  }, [
    businessHours,
    profile,
    refreshProfile,
    session,
    tenantId,
    timezone,
  ]);

  // Session gate only — paint chrome ASAP while profile/tenant boot.
  if (!ready || !session) {
    return (
      <div className="sp-app">
        <div className="sp-loading">Loading…</div>
      </div>
    );
  }

  const chromeName = studioName ?? (profile
    ? nameFromProfile(profile, session)
    : provisionalName(session));
  const chromeInitials = initialsFromName(chromeName);
  const planLabel = profile ? planNavLabel(profile.selected_plan) : "…";

  function handleAgentFabClick() {
    if (profile && !planHasAiAssistant(profile.selected_plan)) {
      router.push("/dashboard/settings/subscription");
      return;
    }
    setAgentOpen(true);
  }

  return (
    <div className="sp-app">
      <div className="sp-shell">
        <DashboardNav
          initials={chromeInitials}
          avatarUrl={profile?.avatar_url}
          studioName={chromeName}
          planLabel={planLabel}
        />
        <main className="sp-main">
          <div className="sp-main-inner">
            {contextValue ? (
              <DashboardContext.Provider value={contextValue}>
                {children}
              </DashboardContext.Provider>
            ) : (
              <div className="sp-loading">Loading…</div>
            )}
          </div>
        </main>
        {contextValue ? (
          <>
            <AgentFab
              hidden={agentOpen}
              onClick={handleAgentFabClick}
            />
            {agentOpen ? (
              <AgentChatPanel
                open={agentOpen}
                onClose={() => setAgentOpen(false)}
              />
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
