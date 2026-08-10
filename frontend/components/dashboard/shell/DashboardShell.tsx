"use client";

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

import { AgentChatPanel } from "@/components/dashboard/agent/AgentChatPanel";
import { AgentFab } from "@/components/dashboard/agent/AgentFab";
import { DashboardNav } from "@/components/dashboard/shell/DashboardNav";
import { findExistingTenantId } from "@/lib/ensure-tenant";
import { getTenantStudioName } from "@/lib/bookings-api";
import { fetchMyProfile, type Profile } from "@/lib/profile-api";
import { getSupabase } from "@/lib/supabase";

import "@/components/dashboard/agent/agent-chat.css";
import "@/components/dashboard/styles/dashboard.css";

type DashboardContextValue = {
  profile: Profile;
  session: Session;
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
    void fetchMyProfile(supabase, session)
      .then((next) => {
        if (cancelled) {
          return;
        }
        if (next.onboarding_status !== "done") {
          router.replace("/onboarding");
          return;
        }
        setProfile(next);
      })
      .catch(() => {
        if (!cancelled) {
          router.replace("/onboarding");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [ready, router, session, supabase]);

  useEffect(() => {
    if (!supabase || !session || !profile) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const tenantId = await findExistingTenantId(supabase, session.user.id);
        if (!tenantId || cancelled) {
          return;
        }
        const name = await getTenantStudioName(supabase, tenantId);
        if (!cancelled && name) {
          setStudioName(name);
        }
      } catch {
        // Keep the nav fallback label if tenant name cannot be loaded.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [profile, session, supabase]);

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
      displayName,
      initials: initialsFromName(displayName),
      refreshProfile,
    };
  }, [profile, refreshProfile, session]);

  if (!contextValue) {
    return (
      <div className="sp-app">
        <div className="sp-loading">Loading…</div>
      </div>
    );
  }

  const planLabel =
    contextValue.profile.selected_plan === "pro"
      ? "Pro plan"
      : contextValue.profile.selected_plan === "salon"
        ? "Salon plan"
        : "Free plan";

  return (
    <DashboardContext.Provider value={contextValue}>
      <div className="sp-app">
        <div className="sp-shell">
          <DashboardNav
            initials={contextValue.initials}
            studioName={studioName ?? contextValue.displayName}
            planLabel={planLabel}
          />
          <main className="sp-main">
            <div className="sp-main-inner">{children}</div>
          </main>
          <AgentFab
            hidden={agentOpen}
            onClick={() => setAgentOpen(true)}
          />
          <AgentChatPanel
            open={agentOpen}
            onClose={() => setAgentOpen(false)}
          />
        </div>
      </div>
    </DashboardContext.Provider>
  );
}
