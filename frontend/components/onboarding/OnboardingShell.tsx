"use client";

import type { ReactNode } from "react";

import { BrandMoodAside } from "@/components/brand/BrandMoodAside";

import "./onboarding-screen.css";

type OnboardingShellProps = {
  children: ReactNode;
};

export function OnboardingShell({ children }: OnboardingShellProps) {
  return (
    <div className="ob-root">
      <div className="ob-layout">
        <BrandMoodAside
          title="A few steps to go live"
          body="Import your site or enter details by hand. Your public booking page follows."
        />
        <div className="ob-main">{children}</div>
      </div>
    </div>
  );
}
