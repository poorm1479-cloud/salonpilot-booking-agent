"use client";

import {
  Bell,
  CircleUserRound,
  Clock,
  CreditCard,
  Layers,
  LogOut,
  MessageCircle,
  MessageSquare,
  MessageSquareText,
  Receipt,
  ShieldBan,
  Wrench,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { ColorModeToggle } from "@/components/dashboard/shell/ColorModeToggle";
import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import { getSupabase } from "@/lib/supabase";

type SettingsRowBase = {
  id: string;
  label: string;
  subtitle: ReactNode;
  icon: typeof Wrench;
};

type NavRow = SettingsRowBase & {
  kind: "nav";
  onClick?: () => void;
};

type ToggleRow = SettingsRowBase & {
  kind: "toggle";
  checked: boolean;
  onChange: (next: boolean) => void;
};

type SettingsRow = NavRow | ToggleRow;

type SettingsSection = {
  title?: string;
  rows: SettingsRow[];
};

function SettingsIcon({ icon: Icon }: { icon: typeof Wrench }) {
  return (
    <span className="sp-settings-icon" aria-hidden>
      <Icon size={18} strokeWidth={1.75} />
    </span>
  );
}

export function SettingsScreen() {
  const router = useRouter();
  const supabase = getSupabase();
  const { displayName, profile, session } = useDashboard();
  const [pushOn, setPushOn] = useState(true);
  const [chatOn, setChatOn] = useState(true);

  const email = session.user.email ?? null;
  const usernameLabel = profile.username?.trim()
    ? `@${profile.username.trim()}`
    : null;

  async function handleLogout() {
    if (supabase) {
      await supabase.auth.signOut();
    }
    router.replace("/auth/login");
  }

  const sections: SettingsSection[] = [
    {
      title: "Business",
      rows: [
        {
          id: "hours",
          kind: "nav",
          label: "Business Hours",
          subtitle: "Mon–Sat · 9:00 AM – 6:00 PM",
          icon: Clock,
        },
        {
          id: "services",
          kind: "nav",
          label: "Services",
          subtitle: "4 services · $45 – $200",
          icon: Wrench,
        },
        {
          id: "booking-page",
          kind: "nav",
          label: "Booking Page",
          subtitle: "Name, photo, description",
          icon: Layers,
          onClick: () => router.push("/dashboard/book-link"),
        },
      ],
    },
    {
      title: "Notifications",
      rows: [
        {
          id: "sms",
          kind: "nav",
          label: "SMS Reminders",
          subtitle: "24h before · Custom message",
          icon: MessageSquare,
        },
        {
          id: "push",
          kind: "toggle",
          label: "Push Notifications",
          subtitle: "New bookings & changes",
          icon: Bell,
          checked: pushOn,
          onChange: setPushOn,
        },
      ],
    },
    {
      title: "Policies",
      rows: [
        {
          id: "noshow",
          kind: "nav",
          label: "No-show Policy",
          subtitle: "$50 deposit · 24h cancellation",
          icon: ShieldBan,
        },
        {
          id: "stripe",
          kind: "nav",
          label: "Stripe Connect",
          subtitle: (
            <span className="sp-settings-status is-connected">
              <i aria-hidden />
              Connected
            </span>
          ),
          icon: CreditCard,
        },
      ],
    },
    {
      title: "AI chat",
      rows: [
        {
          id: "welcome",
          kind: "nav",
          label: "Welcome Message",
          subtitle: "Greeting shown when chat opens",
          icon: MessageSquareText,
        },
        {
          id: "chat",
          kind: "toggle",
          label: "Chat Booking",
          subtitle: "AI assistant on booking page",
          icon: MessageCircle,
          checked: chatOn,
          onChange: setChatOn,
        },
      ],
    },
    {
      title: "Account",
      rows: [
        {
          id: "subscription",
          kind: "nav",
          label: "Subscription",
          subtitle: "Plan & billing",
          icon: Receipt,
        },
        {
          id: "signout",
          kind: "nav",
          label: "Sign out",
          subtitle: displayName,
          icon: LogOut,
          onClick: () => {
            void handleLogout();
          },
        },
      ],
    },
  ];

  return (
    <div className="sp-screen sp-screen-settings">
      <div className="sp-settings-sticky">
        <header className="sp-page-header">
          <h1>Settings</h1>
          <ColorModeToggle />
        </header>
      </div>

      <div className="sp-settings-scroll">
        <section className="sp-settings-block sp-settings-profile" aria-label="Profile">
          <button
            type="button"
            className="sp-settings-profile-card"
            onClick={() => router.push("/dashboard/settings/profile")}
          >
            <div className="sp-avatar-lg" aria-hidden>
              <CircleUserRound size={34} strokeWidth={1.5} />
            </div>
            <div className="sp-settings-profile-copy">
              <strong>{displayName}</strong>
              {email ? <span>{email}</span> : null}
              {usernameLabel ? (
                <span className="sp-settings-profile-username">
                  {usernameLabel}
                </span>
              ) : null}
            </div>
            <span className="sp-chevron" aria-hidden>
              ›
            </span>
          </button>
        </section>

        {sections.map((section, index) => (
          <section
            key={section.title ?? `section-${index}`}
            className="sp-settings-block"
          >
            {section.title ? (
              <div className="sp-settings-block-head">
                <h2>{section.title}</h2>
              </div>
            ) : null}
            <ul className="sp-settings-list">
              {section.rows.map((row) => {
                const isDanger = row.id === "signout";
                return (
                  <li key={row.id}>
                    {row.kind === "toggle" ? (
                      <div
                        className={
                          isDanger
                            ? "sp-settings-row is-danger"
                            : "sp-settings-row"
                        }
                      >
                        <SettingsIcon icon={row.icon} />
                        <span className="sp-settings-copy">
                          <span className="sp-settings-label">{row.label}</span>
                          <span className="sp-settings-sub">{row.subtitle}</span>
                        </span>
                        <button
                          type="button"
                          className={
                            row.checked
                              ? "sp-toggle is-on"
                              : "sp-toggle"
                          }
                          role="switch"
                          aria-checked={row.checked}
                          aria-label={row.label}
                          onClick={() => row.onChange(!row.checked)}
                        >
                          <span className="sp-toggle-knob" aria-hidden />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className={
                          isDanger
                            ? "sp-settings-row is-danger"
                            : "sp-settings-row"
                        }
                        onClick={row.onClick}
                      >
                        <SettingsIcon icon={row.icon} />
                        <span className="sp-settings-copy">
                          <span className="sp-settings-label">{row.label}</span>
                          <span className="sp-settings-sub">{row.subtitle}</span>
                        </span>
                        <span className="sp-chevron" aria-hidden>
                          ›
                        </span>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
