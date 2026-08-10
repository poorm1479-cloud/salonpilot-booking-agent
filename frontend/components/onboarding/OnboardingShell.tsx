"use client";

import { useState, type ReactNode } from "react";

import "./onboarding-screen.css";

type Theme = "dark" | "light";

type OnboardingShellProps = {
  children: ReactNode;
};

export function OnboardingShell({ children }: OnboardingShellProps) {
  const [theme, setTheme] = useState<Theme>("dark");

  return (
    <div className="ob-root" data-theme={theme}>
      <button
        type="button"
        className="ob-theme-toggle"
        onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
        aria-label="Toggle theme"
      >
        <span aria-hidden>{theme === "dark" ? "☀" : "☾"}</span>
      </button>
      {children}
    </div>
  );
}
