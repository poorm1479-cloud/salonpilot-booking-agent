"use client";

import { useState, type ReactNode } from "react";

import { SchemeIconToggle } from "@/components/theme/SchemeIconToggle";

import "./onboarding-screen.css";

type Theme = "dark" | "light";

type OnboardingShellProps = {
  children: ReactNode;
};

export function OnboardingShell({ children }: OnboardingShellProps) {
  const [theme, setTheme] = useState<Theme>("light");

  return (
    <div className="ob-root" data-theme={theme}>
      <SchemeIconToggle
        className="ob-theme-toggle"
        scheme={theme}
        onToggle={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
      />
      {children}
    </div>
  );
}
