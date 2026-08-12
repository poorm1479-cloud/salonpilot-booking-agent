"use client";

import { ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import "@/components/auth/auth.css";

type SettingsCategoryLayoutProps = {
  title: string;
  backHref?: string;
  backLabel?: string;
  children: ReactNode;
};

export function SettingsCategoryLayout({
  title,
  backHref = "/dashboard/settings",
  backLabel = "More",
  children,
}: SettingsCategoryLayoutProps) {
  const router = useRouter();

  return (
    <div className="sp-screen sp-screen-settings sp-profile-edit">
      <div className="sp-settings-sticky">
        <header className="sp-detail-nav">
          <button
            type="button"
            className="sp-detail-back"
            onClick={() => router.push(backHref)}
          >
            <ChevronLeft size={22} strokeWidth={2} aria-hidden />
            {backLabel}
          </button>
        </header>

        <header className="sp-page-header">
          <h1>{title}</h1>
        </header>
      </div>

      <div className="sp-settings-scroll">{children}</div>
    </div>
  );
}
