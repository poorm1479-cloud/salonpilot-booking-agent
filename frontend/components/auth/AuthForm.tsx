"use client";

import Link from "next/link";
import type { FormEvent } from "react";

export type AuthMode = "login" | "signup";

type AuthFormProps = {
  mode: AuthMode;
  email: string;
  password: string;
  showPassword: boolean;
  busy: boolean;
  error: string | null;
  info: string | null;
  switchHref: string;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onTogglePassword: () => void;
  onForgotPassword: () => void;
  onSocialClick: (provider: "google" | "apple") => void;
  onSubmit: () => void;
};

function ScissorsLogo() {
  return (
    <svg viewBox="0 0 40 40" fill="none" aria-hidden>
      <line
        x1="16"
        y1="8"
        x2="24"
        y2="24"
        stroke="white"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <line
        x1="24"
        y1="8"
        x2="16"
        y2="24"
        stroke="white"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <circle
        cx="20"
        cy="20"
        r="2"
        fill="#2AABEE"
        stroke="white"
        strokeWidth="1.5"
      />
      <ellipse
        cx="13"
        cy="29"
        rx="4"
        ry="4.5"
        fill="none"
        stroke="white"
        strokeWidth="1.5"
      />
      <ellipse
        cx="27"
        cy="29"
        rx="4"
        ry="4.5"
        fill="none"
        stroke="white"
        strokeWidth="1.5"
      />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg className="as-social-icon" viewBox="0 0 20 20" aria-hidden>
      <path
        d="M19.6 10.2c0-.7-.1-1.4-.2-2H10v3.8h5.4c-.2 1.2-1 2.3-2.1 3v2.5h3.3c2-1.8 3-4.5 3-7.3z"
        fill="#4285F4"
      />
      <path
        d="M10 20c2.8 0 5.2-.9 6.9-2.5l-3.3-2.5c-.9.6-2.1 1-3.6 1-2.8 0-5.1-1.9-6-4.4H.6v2.6C2.3 17.8 5.9 20 10 20z"
        fill="#34A853"
      />
      <path
        d="M4 11.6c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V5H.6C-.1 6.3-.4 7.6-.4 9s.5 2.7 1 3.6L4 11.6z"
        fill="#FBBC05"
      />
      <path
        d="M10 3.6c1.6 0 3 .5 4.1 1.6L17 2.3C15.2.9 12.8 0 10 0 5.9 0 2.3 2.2.6 5.4L4 8c.9-2.5 3.2-4.4 6-4.4z"
        fill="#EA4335"
      />
    </svg>
  );
}

function AppleIcon() {
  return (
    <svg className="as-social-icon" viewBox="0 0 20 20" aria-hidden>
      <path
        d="M17.05 12.54c-.03-.07-.5-1.03-.5-1.03a5.85 5.85 0 01-.28-1.8c0-1.42.55-2.39 1.63-2.9-.86-1.23-2.14-1.37-2.6-1.39-.55-.06-1.14.14-1.58.14-.45 0-1.07-.13-1.56-.13-1.59.02-3.1 1.02-3.89 2.47-1.68 2.9-.43 7.2 1.18 9.56.81 1.16 1.76 2.46 3 2.41 1.21-.05 1.67-.77 3.13-.77s1.87.77 3.15.75c1.3-.02 2.12-1.17 2.9-2.34.58-.83 1-1.73 1.22-2.18-2.68-1.03-2.8-4.78-.8-6.79zM14.28 2.55C15 1.69 15.46.5 15.33-.7c-1.07.05-2.34.74-3.09 1.62-.68.8-1.28 2.02-1.12 3.2 1.18.04 2.39-.65 3.16-1.57z"
        fill="currentColor"
      />
    </svg>
  );
}

export function AuthForm({
  mode,
  email,
  password,
  showPassword,
  busy,
  error,
  info,
  switchHref,
  onEmailChange,
  onPasswordChange,
  onTogglePassword,
  onForgotPassword,
  onSocialClick,
  onSubmit,
}: AuthFormProps) {
  const isLogin = mode === "login";

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }

  return (
    <form className="as-screen" onSubmit={handleSubmit}>
      <div className="as-logo-area">
        <div className="as-logo-icon">
          <ScissorsLogo />
        </div>
        <h1>{isLogin ? "Welcome back" : "Create your account"}</h1>
        <p>
          {isLogin
            ? "Sign in to manage your salon"
            : "Start managing your salon in minutes"}
        </p>
      </div>

      {error ? <p className="as-msg as-msg-error">{error}</p> : null}
      {info ? <p className="as-msg as-msg-info">{info}</p> : null}

      <div className="as-form-group">
        <label htmlFor="auth-email">Email</label>
        <input
          id="auth-email"
          type="email"
          placeholder="you@example.com"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => onEmailChange(event.target.value)}
        />
      </div>

      <div className="as-form-group">
        <label htmlFor="auth-password">Password</label>
        <div className="as-password-wrap">
          <input
            id="auth-password"
            type={showPassword ? "text" : "password"}
            placeholder={
              isLogin ? "Enter your password" : "At least 8 characters"
            }
            autoComplete={isLogin ? "current-password" : "new-password"}
            required
            minLength={isLogin ? undefined : 8}
            value={password}
            onChange={(event) => onPasswordChange(event.target.value)}
          />
          <button
            type="button"
            className="as-icon-btn"
            onClick={onTogglePassword}
            aria-label={showPassword ? "Hide password" : "Show password"}
          >
            {showPassword ? "Hide" : "Show"}
          </button>
        </div>
      </div>

      {isLogin ? (
        <div className="as-forgot">
          <button
            type="button"
            className="as-btn-text"
            style={{ padding: 0, fontSize: 13 }}
            disabled={busy}
            onClick={onForgotPassword}
          >
            Forgot password?
          </button>
        </div>
      ) : null}

      <button type="submit" className="as-btn-primary" disabled={busy}>
        {busy
          ? isLogin
            ? "Signing in…"
            : "Creating account…"
          : isLogin
            ? "Sign in"
            : "Create account"}
      </button>

      <div className="as-divider">or</div>

      <button
        type="button"
        className="as-btn-secondary"
        disabled={busy}
        onClick={() => onSocialClick("google")}
      >
        <GoogleIcon />
        Continue with Google
      </button>

      <button
        type="button"
        className="as-btn-secondary"
        style={{ marginTop: 10 }}
        disabled={busy}
        onClick={() => onSocialClick("apple")}
      >
        <AppleIcon />
        Continue with Apple
      </button>

      <div className="as-switch">
        {isLogin ? "Don't have an account? " : "Already have an account? "}
        <Link href={switchHref} className="as-switch-link">
          {isLogin ? "Sign up" : "Log in"}
        </Link>
      </div>
    </form>
  );
}
