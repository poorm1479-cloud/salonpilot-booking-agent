"use client";

import type { ReactNode } from "react";

import "./onboarding-screen.css";

type OnboardingShellProps = {
  children: ReactNode;
};

export function OnboardingShell({ children }: OnboardingShellProps) {
  return (
    <div className="ob-root">
      <div className="ob-layout">
        <div className="ob-main">{children}</div>
      </div>
    </div>
  );
}
