"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { LandingPage } from "@/components/landing/LandingPage";
import { fetchMyProfile } from "@/lib/profile-api";
import { getSupabase } from "@/lib/supabase";

export default function HomePage() {
  const router = useRouter();
  const supabase = getSupabase();
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    if (!supabase) {
      return;
    }

    let cancelled = false;

    void (async () => {
      const { data } = await supabase.auth.getSession();
      const session = data.session;
      if (!session || cancelled) {
        return;
      }

      setRedirecting(true);
      try {
        const profile = await fetchMyProfile(supabase, session);
        if (cancelled) {
          return;
        }
        router.replace(
          profile.onboarding_status === "done" ? "/dashboard" : "/onboarding",
        );
      } catch {
        if (!cancelled) {
          router.replace("/onboarding");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [router, supabase]);

  if (redirecting) {
    return (
      <div
        style={{
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          background: "#0E1621",
          color: "#8B9BAA",
          fontFamily:
            "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
          fontSize: 14,
        }}
      >
        Loading…
      </div>
    );
  }

  return <LandingPage />;
}
