"use client";

import {
  BarChart3,
  Bell,
  Bot,
  CalendarDays,
  Copy,
  CreditCard,
  Eye,
  Home,
  Smartphone,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { SettingsIcon } from "@/components/dashboard/settings/settings-ui";
import { useSettingsSummaries } from "@/components/dashboard/settings/useSettingsSummaries";
import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import { planLabel, planSubtitle } from "@/lib/pricing-plans";

type HubCategory = {
  id: string;
  label: string;
  subtitle: string;
  icon: LucideIcon;
  tone: "accent" | "muted";
  href: string;
};

function displayBookUrl(url: string): string {
  return url.replace(/^https?:\/\//, "");
}

function SettingsHubCard({
  category,
  onClick,
}: {
  category: HubCategory;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="sp-settings-hub-card"
      onClick={onClick}
    >
      <SettingsIcon icon={category.icon} tone={category.tone} />
      <span className="sp-settings-copy">
        <span className="sp-settings-label">{category.label}</span>
        <span className="sp-settings-sub">{category.subtitle}</span>
      </span>
      <span className="sp-chevron" aria-hidden>
        ›
      </span>
    </button>
  );
}

export function SettingsScreen() {
  const router = useRouter();
  const { displayName, initials, profile, session } = useDashboard();
  const { bookUrl, bookingRulesSummary, businessInfoSummary, notificationsSummary } =
    useSettingsSummaries();

  const [copied, setCopied] = useState(false);
  const email = session.user.email ?? null;

  const categories: HubCategory[] = [
    {
      id: "salon",
      label: "Your Salon",
      subtitle: businessInfoSummary,
      icon: Home,
      tone: "accent",
      href: "/dashboard/settings/salon",
    },
    {
      id: "booking-rules",
      label: "Booking Rules",
      subtitle: bookingRulesSummary,
      icon: CalendarDays,
      tone: "accent",
      href: "/dashboard/settings/booking-rules",
    },
    {
      id: "notifications",
      label: "Notifications",
      subtitle: notificationsSummary,
      icon: Bell,
      tone: "accent",
      href: "/dashboard/settings/notifications",
    },
    {
      id: "payments",
      label: "Payments",
      subtitle: "Not enabled",
      icon: CreditCard,
      tone: "muted",
      href: "/dashboard/settings/payments",
    },
    {
      id: "subscription",
      label: "Subscription",
      subtitle: planSubtitle(profile.selected_plan),
      icon: BarChart3,
      tone: "accent",
      href: "/dashboard/settings/subscription",
    },
    {
      id: "ai",
      label: "AI",
      subtitle: "Phone answering & in-app agent",
      icon: Bot,
      tone: "muted",
      href: "/dashboard/settings/ai",
    },
  ];

  async function handleCopyLink() {
    if (!bookUrl) {
      return;
    }
    try {
      await navigator.clipboard.writeText(bookUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  function handleShareSms() {
    if (!bookUrl) {
      return;
    }
    const body = encodeURIComponent(`Book with me: ${bookUrl}`);
    window.location.href = `sms:?&body=${body}`;
  }

  function handlePreviewBookingPage() {
    if (!bookUrl) {
      return;
    }
    window.open(bookUrl, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="sp-screen sp-screen-settings">
      <div className="sp-settings-scroll">
        <button
          type="button"
          className="sp-settings-profile-card"
          aria-label="Edit profile"
          onClick={() => router.push("/dashboard/settings/profile")}
        >
          <div className="sp-settings-avatar" aria-hidden>
            {profile.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={profile.avatar_url} alt="" />
            ) : (
              initials
            )}
          </div>
          <div className="sp-settings-profile-copy">
            <strong className="sp-settings-profile-name">{displayName}</strong>
            {email ? (
              <span className="sp-settings-profile-email">{email}</span>
            ) : null}
            <span className="sp-settings-profile-plan">
              {planLabel(profile.selected_plan)}
            </span>
          </div>
          <span className="sp-chevron" aria-hidden>
            ›
          </span>
        </button>

        <section className="sp-settings-block">
          <div className="sp-settings-block-head">
            <h2>Booking Link</h2>
          </div>
          <div className="sp-settings-booking-card">
            <div className="sp-settings-booking-url">
              <span className="sp-settings-booking-url-text">
                {bookUrl ? displayBookUrl(bookUrl) : "Set up your booking link"}
              </span>
            </div>
            <div className="sp-settings-share-row">
              <button
                type="button"
                className="sp-settings-share-btn"
                onClick={handlePreviewBookingPage}
                disabled={!bookUrl}
              >
                <Eye size={14} strokeWidth={1.85} aria-hidden />
                Preview
              </button>
              <button
                type="button"
                className="sp-settings-share-btn"
                onClick={handleShareSms}
                disabled={!bookUrl}
              >
                <Smartphone size={14} strokeWidth={1.85} aria-hidden />
                SMS
              </button>
              <button
                type="button"
                className={
                  copied
                    ? "sp-settings-share-btn is-copied"
                    : "sp-settings-share-btn"
                }
                onClick={() => {
                  void handleCopyLink();
                }}
                disabled={!bookUrl}
              >
                <Copy size={14} strokeWidth={1.85} aria-hidden />
                {copied ? "Copied!" : "Copy"}
              </button>
            </div>
          </div>
        </section>

        <section className="sp-settings-block" aria-label="Settings categories">
          <ul className="sp-settings-hub-list">
            {categories.map((category) => (
              <li key={category.id}>
                <SettingsHubCard
                  category={category}
                  onClick={() => router.push(category.href)}
                />
              </li>
            ))}
          </ul>
        </section>

        <button
          type="button"
          className="sp-settings-help"
          onClick={() => router.push("/dashboard/settings/help")}
        >
          Help & Support
        </button>
        <p className="sp-settings-version">SalonPilot v0.1.0</p>
      </div>
    </div>
  );
}
