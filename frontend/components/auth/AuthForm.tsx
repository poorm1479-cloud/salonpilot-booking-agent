"use client";

import Link from "next/link";
import type { FormEvent } from "react";

import { AuthPasswordField } from "./AuthPasswordField";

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
  onSubmit: () => void;
};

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
  onSubmit,
}: AuthFormProps) {
  const isLogin = mode === "login";

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit}>
      <header className="auth-form-header">
        <h2 className="auth-title">
          {isLogin ? "Welcome back" : "Create your account"}
        </h2>
        <div className="auth-subtitle">
          {isLogin
            ? "Sign in to run today’s schedule."
            : "Free forever — calendar, booking and clients included."}
        </div>
      </header>

      {error ? <p className="auth-error">{error}</p> : null}
      {info ? <p className="auth-success">{info}</p> : null}

      <div className="auth-form-fields">
        <div className="auth-field">
          <label htmlFor="auth-email">Email</label>
          <input
            id="auth-email"
            className="auth-input"
            type="email"
            placeholder="you@example.com"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => onEmailChange(event.target.value)}
          />
        </div>

        <AuthPasswordField
          value={password}
          showPassword={showPassword}
          placeholder={isLogin ? "Enter your password" : "Create a password"}
          onChange={onPasswordChange}
          onToggleVisibility={onTogglePassword}
        />

        {isLogin ? (
          <div className="auth-forgot">
            <button
              type="button"
              className="auth-text-btn"
              onClick={onForgotPassword}
            >
              Forgot password?
            </button>
          </div>
        ) : null}
      </div>

      <div className="auth-form-actions">
        <button
          type="submit"
          className="auth-btn auth-btn-primary"
          disabled={busy}
        >
          {busy
            ? isLogin
              ? "Signing in…"
              : "Creating account…"
            : isLogin
              ? "Sign in"
              : "Create account"}
        </button>

        {!isLogin ? (
          <div className="auth-legal">
            By creating an account you agree to our Terms and Privacy Policy.
            Calendar, booking and clients are free — no card required.
          </div>
        ) : null}
      </div>

      <div className="auth-switch">
        {isLogin ? "Don’t have an account?" : "Already have an account?"}{" "}
        <Link href={switchHref} className="auth-text-link">
          {isLogin ? "Sign up" : "Sign in"}
        </Link>
      </div>
    </form>
  );
}
