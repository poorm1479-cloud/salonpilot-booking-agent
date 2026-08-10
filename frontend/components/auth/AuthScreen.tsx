"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { AuthBrandHeader } from "./AuthBrandHeader";
import { AuthForm, type AuthMode } from "./AuthForm";
import { AuthShell } from "./AuthShell";
import { getSupabase } from "@/lib/supabase";

type AuthScreenProps = {
  mode: AuthMode;
};

function AuthScreenInner({ mode }: AuthScreenProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = getSupabase();
  const isLogin = mode === "login";
  const switchHref = isLogin ? "/auth/signup" : "/auth/login";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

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
    <AuthShell>
      <AuthBrandHeader />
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
        onSubmit={() => {
          void handleSubmit();
        }}
      />
    </AuthShell>
  );
}

export function AuthScreen({ mode }: AuthScreenProps) {
  return (
    <Suspense fallback={null}>
      <AuthScreenInner mode={mode} />
    </Suspense>
  );
}
