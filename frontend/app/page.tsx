"use client";

import { DM_Sans } from "next/font/google";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { LandingPage } from "@/components/landing/LandingPage";
import { fetchMyProfile } from "@/lib/profile-api";
import { getSupabase } from "@/lib/supabase";

const landingFont = DM_Sans({
  subsets: ["latin"],
  variable: "--font-auth-body",
  weight: ["400", "500", "600", "700"],
});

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
        className={landingFont.variable}
        style={{
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          color: "#737373",
          fontFamily: "var(--font-auth-body), system-ui, sans-serif",
          fontSize: 14,
        }}
      >
        Loading…
      </div>
    );
  }

  return (
    <div className={landingFont.variable}>
      <LandingPage />
    </div>
  );
}
