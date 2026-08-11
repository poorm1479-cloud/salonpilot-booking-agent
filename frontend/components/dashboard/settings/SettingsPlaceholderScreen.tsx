"use client";

import { ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";

import { ColorModeToggle } from "@/components/dashboard/shell/ColorModeToggle";

import "@/components/auth/auth.css";

type SettingsPlaceholderScreenProps = {
  title: string;
  summary: string;
  details: string;
};

export function SettingsPlaceholderScreen({
  title,
  summary,
  details,
}: SettingsPlaceholderScreenProps) {
  const router = useRouter();

  return (
    <div className="sp-screen sp-screen-settings sp-profile-edit">
      <div className="sp-settings-sticky">
        <header className="sp-detail-nav">
          <button
            type="button"
            className="sp-detail-back"
            onClick={() => router.push("/dashboard/settings")}
          >
            <ChevronLeft size={22} strokeWidth={2} aria-hidden />
            Settings
          </button>
          <ColorModeToggle />
        </header>

        <header className="sp-page-header">
          <h1>{title}</h1>
        </header>
      </div>

      <div className="sp-settings-scroll">
        <section className="sp-settings-block">
          <div className="sp-settings-block-head">
            <h2>{summary}</h2>
          </div>
          <p className="sp-settings-inline-status">{details}</p>
        </section>
      </div>
    </div>
  );
}
