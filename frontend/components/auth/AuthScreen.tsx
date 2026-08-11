"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { ColorModeToggle } from "@/components/dashboard/shell/ColorModeToggle";
import { getSupabase } from "@/lib/supabase";
import {
  APPEARANCE_CHANGE_EVENT,
  getStoredColorMode,
  resolveScheme,
  type ResolvedScheme,
} from "@/lib/theme";

import { AuthForm, type AuthMode } from "./AuthForm";

import "./auth-screen.css";

type AuthScreenProps = {
  mode: AuthMode;
};

function AuthScreenInner({ mode }: AuthScreenProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = getSupabase();
  const isLogin = mode === "login";
  const switchHref = isLogin ? "/auth/signup" : "/auth/login";

  const [scheme, setScheme] = useState<ResolvedScheme>("light");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => {
      setScheme(resolveScheme(getStoredColorMode()));
    };
    sync();
    window.addEventListener(APPEARANCE_CHANGE_EVENT, sync);
    return () => window.removeEventListener(APPEARANCE_CHANGE_EVENT, sync);
  }, []);

  useEffect(() => {
    if (!isLogin) {
      return;
    }
    if (searchParams.get("notice") === "confirm-email") {
      setInfo("Account created. Check your email to confirm, then sign in.");
    }
  }, [isLogin, searchParams]);

  function resetMessages() {
    setError(null);
    setInfo(null);
  }

  async function handleForgotPassword() {
    resetMessages();
    if (!supabase) {
      setError(
        "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
      );
      return;
    }
    const trimmed = email.trim();
    if (!trimmed) {
      setError("Enter your email above, then tap Forgot password.");
      return;
    }
    setBusy(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        trimmed,
        {
          redirectTo:
            typeof window !== "undefined"
              ? `${window.location.origin}/auth/login`
              : undefined,
        },
      );
      if (resetError) {
        setError(resetError.message);
        return;
      }
      setInfo("Password reset email sent. Check your inbox.");
    } finally {
      setBusy(false);
    }
  }

  function handleSocialClick(provider: "google" | "apple") {
    resetMessages();
    const label = provider === "google" ? "Google" : "Apple";
    setInfo(`${label} sign-in is coming soon. Use email for now.`);
  }

  async function handleSubmit() {
    resetMessages();
    if (!supabase) {
      setError(
        "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
      );
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError("Email and password are required.");
      return;
    }

    setBusy(true);
    try {
      if (isLogin) {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (signInError) {
          setError(signInError.message);
          return;
        }
        router.push("/onboarding");
        return;
      }

      const { data, error: signUpError } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
      });
      if (signUpError) {
        setError(signUpError.message);
        return;
      }
      if (!data.session) {
        router.push("/auth/login?notice=confirm-email");
        return;
      }
      router.push("/onboarding");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="as-root" data-theme={scheme}>
      <ColorModeToggle className="as-theme-toggle" />

      <AuthForm
        mode={mode}
        email={email}
        password={password}
        showPassword={showPassword}
        busy={busy}
        error={error}
        info={info}
        switchHref={switchHref}
        onEmailChange={setEmail}
        onPasswordChange={setPassword}
        onTogglePassword={() => setShowPassword((value) => !value)}
        onForgotPassword={() => {
          void handleForgotPassword();
        }}
        onSocialClick={handleSocialClick}
        onSubmit={() => {
          void handleSubmit();
        }}
      />
    </div>
  );
}

export function AuthScreen({ mode }: AuthScreenProps) {
  return (
    <Suspense
      fallback={
        <div
          className="as-root"
          data-theme="light"
          style={{
            display: "grid",
            placeItems: "center",
            color: "#8B9BAA",
            fontSize: 14,
          }}
        >
          Loading…
        </div>
      }
    >
      <AuthScreenInner mode={mode} />
    </Suspense>
  );
}
