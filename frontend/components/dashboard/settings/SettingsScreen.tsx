"use client";

import {
  AlarmClock,
  Ban,
  BarChart3,
  Bell,
  Bot,
  CalendarDays,
  Cake,
  CheckCircle2,
  CircleHelp,
  Clock3,
  CreditCard,
  Eye,
  Ghost,
  Home,
  Link2,
  Lock,
  Mail,
  MessageCircle,
  PhoneCall,
  Scissors,
  Smartphone,
  Timer,
  Wallet,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type CSSProperties } from "react";

import { ColorModeToggle } from "@/components/dashboard/shell/ColorModeToggle";
import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import {
  getTenantCalendarContext,
  listSettingsServices,
} from "@/lib/bookings-api";
import {
  findExistingTenantId,
  getTenantBusinessInfo,
} from "@/lib/ensure-tenant";
import {
  formatReminderOffsetLabel,
  getOrCreateTenantNotificationSettings,
  nextReminderOffsetHours,
  updateTenantNotificationSettings,
  type TenantNotificationSettingsPatch,
} from "@/lib/notification-settings";
import {
  hoursFromBusinessHoursPayload,
  summarizeBusinessHours,
} from "@/lib/onboarding-hours";
import { planLabel, planSubtitle } from "@/lib/pricing-plans";
import { getTenantBookLink } from "@/lib/signup-api";
import { getSupabase } from "@/lib/supabase";

type IconTone =
  | "accent"
  | "success"
  | "warning"
  | "danger"
  | "purple"
  | "indigo"
  | "pink"
  | "yellow";

type SettingsIconType = typeof Bell;

type NavRow = {
  id: string;
  kind: "nav";
  label: string;
  subtitle?: string;
  icon: SettingsIconType;
  tone: IconTone;
  value?: string;
  onClick?: () => void;
};

type ToggleRow = {
  id: string;
  kind: "toggle";
  label: string;
  subtitle?: string;
  icon: SettingsIconType;
  tone: IconTone;
  checked: boolean;
  onChange: (next: boolean) => void;
};

type SettingsRow = NavRow | ToggleRow;

type SettingsSection = {
  title: string;
  rows: SettingsRow[];
};

const TONE_STYLE: Record<IconTone, CSSProperties> = {
  accent: { background: "rgba(42, 171, 238, 0.12)", color: "#2AABEE" },
  success: { background: "rgba(52, 199, 89, 0.12)", color: "#34C759" },
  warning: { background: "rgba(255, 159, 10, 0.12)", color: "#FF9F0A" },
  danger: { background: "rgba(255, 59, 48, 0.12)", color: "#FF3B30" },
  purple: { background: "rgba(175, 82, 222, 0.12)", color: "#AF52DE" },
  indigo: { background: "rgba(99, 102, 241, 0.12)", color: "#6366F1" },
  pink: { background: "rgba(255, 107, 107, 0.12)", color: "#FF6B6B" },
  yellow: { background: "rgba(255, 214, 10, 0.12)", color: "#E6C200" },
};

function displayBookUrl(url: string): string {
  return url.replace(/^https?:\/\//, "");
}

function SettingsIcon({
  icon: Icon,
  tone,
}: {
  icon: SettingsIconType;
  tone: IconTone;
}) {
  return (
    <span className="sp-settings-icon" style={TONE_STYLE[tone]} aria-hidden>
      <Icon size={17} strokeWidth={1.85} />
    </span>
  );
}

function SettingsRowView({ row }: { row: SettingsRow }) {
  const body = (
    <>
      <SettingsIcon icon={row.icon} tone={row.tone} />
      <span className="sp-settings-copy">
        <span className="sp-settings-label">{row.label}</span>
        {row.subtitle ? (
          <span className="sp-settings-sub">{row.subtitle}</span>
        ) : null}
      </span>
    </>
  );

  if (row.kind === "toggle") {
    return (
      <div className="sp-settings-row">
        {body}
        <button
          type="button"
          className={row.checked ? "sp-toggle is-on" : "sp-toggle"}
          role="switch"
          aria-checked={row.checked}
          aria-label={row.label}
          onClick={() => row.onChange(!row.checked)}
        >
          <span className="sp-toggle-knob" aria-hidden />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      className="sp-settings-row"
      onClick={row.onClick}
      disabled={!row.onClick}
    >
      {body}
      {row.value ? (
        <span className="sp-settings-value">{row.value}</span>
      ) : null}
      {row.onClick ? (
        <span className="sp-chevron" aria-hidden>
          ›
        </span>
      ) : null}
    </button>
  );
}

export function SettingsScreen() {
  const router = useRouter();
  const supabase = getSupabase();
  const { displayName, initials, profile, session } = useDashboard();

  const [pushOn, setPushOn] = useState(true);
  const [smsOn, setSmsOn] = useState(true);
  const [emailOn, setEmailOn] = useState(true);
  const [birthdayOn, setBirthdayOn] = useState(true);
  const [inactiveOn, setInactiveOn] = useState(true);
  const [reminderOffsetHours, setReminderOffsetHours] = useState(24);
  const [notifReady, setNotifReady] = useState(false);
  const [notifSaving, setNotifSaving] = useState(false);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [autoConfirmOn, setAutoConfirmOn] = useState(false);
  const [paymentsOn, setPaymentsOn] = useState(false);
  const [depositOn, setDepositOn] = useState(false);

  const [businessInfoSummary, setBusinessInfoSummary] = useState("Loading…");
  const [hoursSummary, setHoursSummary] = useState("Loading…");
  const [servicesSummary, setServicesSummary] = useState("Loading…");
  const [bookUrl, setBookUrl] = useState("");
  const [copied, setCopied] = useState(false);

  const email = session.user.email ?? null;

  useEffect(() => {
    let cancelled = false;

    async function loadSummaries() {
      if (!supabase) {
        setBusinessInfoSummary("Unavailable");
        setHoursSummary("Unavailable");
        setServicesSummary("Unavailable");
        setNotifReady(false);
        return;
      }
      try {
        const nextTenantId = await findExistingTenantId(
          supabase,
          session.user.id,
        );
        if (!nextTenantId) {
          if (!cancelled) {
            setBusinessInfoSummary("Not set up");
            setHoursSummary("Not set up");
            setServicesSummary("Not set up");
            setTenantId(null);
            setNotifReady(false);
          }
          return;
        }

        const {
          data: { session: activeSession },
        } = await supabase.auth.getSession();

        const [info, ctx, services, link, notif] = await Promise.all([
          getTenantBusinessInfo(supabase, nextTenantId),
          getTenantCalendarContext(supabase, nextTenantId),
          listSettingsServices(supabase, nextTenantId),
          activeSession?.access_token
            ? getTenantBookLink(nextTenantId, activeSession.access_token).catch(
                () => null,
              )
            : Promise.resolve(null),
          getOrCreateTenantNotificationSettings(supabase, nextTenantId),
        ]);

        if (cancelled) {
          return;
        }

        setTenantId(nextTenantId);

        const salonName = info.name.trim();
        setBusinessInfoSummary(salonName || "Not set up");

        setHoursSummary(
          summarizeBusinessHours(
            hoursFromBusinessHoursPayload(ctx.businessHours),
          ),
        );

        const count = services.length;
        setServicesSummary(
          count === 0
            ? "No services yet"
            : `${count} service${count === 1 ? "" : "s"} configured`,
        );

        if (link?.public_slug) {
          const origin =
            typeof window !== "undefined" ? window.location.origin : "";
          setBookUrl(`${origin}/book/${link.public_slug}`);
        }

        setPushOn(notif.push_enabled);
        setSmsOn(notif.sms_reminders_enabled);
        setEmailOn(notif.email_confirmations_enabled);
        setBirthdayOn(notif.birthday_alerts_enabled);
        setInactiveOn(notif.inactive_client_alerts_enabled);
        setReminderOffsetHours(notif.reminder_offset_hours);
        setNotifReady(true);
      } catch {
        if (!cancelled) {
          setBusinessInfoSummary("Couldn’t load");
          setHoursSummary("Couldn’t load");
          setServicesSummary("Couldn’t load");
          setNotifReady(false);
        }
      }
    }

    void loadSummaries();
    return () => {
      cancelled = true;
    };
  }, [session.user.id, supabase]);

  async function handleLogout() {
    if (supabase) {
      await supabase.auth.signOut();
    }
    router.replace("/auth/login");
  }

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

  async function persistNotificationPatch(
    patch: TenantNotificationSettingsPatch,
    rollback: () => void,
  ) {
    if (!supabase || !tenantId || !notifReady) {
      rollback();
      return;
    }
    setNotifSaving(true);
    try {
      const saved = await updateTenantNotificationSettings(
        supabase,
        tenantId,
        patch,
      );
      setPushOn(saved.push_enabled);
      setSmsOn(saved.sms_reminders_enabled);
      setEmailOn(saved.email_confirmations_enabled);
      setBirthdayOn(saved.birthday_alerts_enabled);
      setInactiveOn(saved.inactive_client_alerts_enabled);
      setReminderOffsetHours(saved.reminder_offset_hours);
    } catch {
      rollback();
    } finally {
      setNotifSaving(false);
    }
  }

  function handlePushChange(next: boolean) {
    const prev = pushOn;
    setPushOn(next);
    void persistNotificationPatch({ push_enabled: next }, () => setPushOn(prev));
  }

  function handleSmsChange(next: boolean) {
    const prev = smsOn;
    setSmsOn(next);
    void persistNotificationPatch(
      { sms_reminders_enabled: next },
      () => setSmsOn(prev),
    );
  }

  function handleEmailChange(next: boolean) {
    const prev = emailOn;
    setEmailOn(next);
    void persistNotificationPatch(
      { email_confirmations_enabled: next },
      () => setEmailOn(prev),
    );
  }

  function handleBirthdayChange(next: boolean) {
    const prev = birthdayOn;
    setBirthdayOn(next);
    void persistNotificationPatch(
      { birthday_alerts_enabled: next },
      () => setBirthdayOn(prev),
    );
  }

  function handleInactiveChange(next: boolean) {
    const prev = inactiveOn;
    setInactiveOn(next);
    void persistNotificationPatch(
      { inactive_client_alerts_enabled: next },
      () => setInactiveOn(prev),
    );
  }

  function handleReminderTimingCycle() {
    const prev = reminderOffsetHours;
    const next = nextReminderOffsetHours(prev);
    setReminderOffsetHours(next);
    void persistNotificationPatch(
      { reminder_offset_hours: next },
      () => setReminderOffsetHours(prev),
    );
  }

  const sections: SettingsSection[] = [
    {
      title: "Business",
      rows: [
        {
          id: "business-info",
          kind: "nav",
          label: "Business Info",
          subtitle: businessInfoSummary,
          icon: Home,
          tone: "accent",
          onClick: () => router.push("/dashboard/settings/business-info"),
        },
        {
          id: "hours",
          kind: "nav",
          label: "Business Hours",
          subtitle: hoursSummary,
          icon: Clock3,
          tone: "success",
          onClick: () => router.push("/dashboard/settings/hours"),
        },
        {
          id: "services",
          kind: "nav",
          label: "Services",
          subtitle: servicesSummary,
          icon: Scissors,
          tone: "purple",
          onClick: () => router.push("/dashboard/settings/services"),
        },
      ],
    },
    {
      title: "AI",
      rows: [
        {
          id: "ai-phone",
          kind: "nav",
          label: "AI Phone Answering",
          subtitle: "Greeting, transfer number, call handling",
          icon: PhoneCall,
          tone: "indigo",
          onClick: () => router.push("/dashboard/settings/ai-phone"),
        },
        {
          id: "ai-agent",
          kind: "nav",
          label: "AI Agent",
          subtitle: "Assistant tone and salon knowledge",
          icon: Bot,
          tone: "purple",
          onClick: () => router.push("/dashboard/settings/ai-agent"),
        },
      ],
    },
    {
      title: "Notifications",
      rows: [
        {
          id: "push",
          kind: "toggle",
          label: "Push Notifications",
          subtitle: "New bookings, reminders",
          icon: Bell,
          tone: "warning",
          checked: pushOn,
          onChange: handlePushChange,
        },
        {
          id: "sms",
          kind: "toggle",
          label: "SMS Reminders",
          subtitle: "Auto-send to clients before appointments",
          icon: MessageCircle,
          tone: "accent",
          checked: smsOn,
          onChange: handleSmsChange,
        },
        {
          id: "reminder-timing",
          kind: "nav",
          label: "Reminder Timing",
          subtitle: "When to send reminders",
          icon: AlarmClock,
          tone: "success",
          value: formatReminderOffsetLabel(reminderOffsetHours),
          onClick:
            notifReady && !notifSaving
              ? handleReminderTimingCycle
              : undefined,
        },
        {
          id: "email",
          kind: "toggle",
          label: "Email Confirmations",
          subtitle: "Send booking confirmation emails",
          icon: Mail,
          tone: "pink",
          checked: emailOn,
          onChange: handleEmailChange,
        },
        {
          id: "birthday",
          kind: "toggle",
          label: "Birthday Alerts",
          subtitle: "Get notified about upcoming birthdays",
          icon: Cake,
          tone: "yellow",
          checked: birthdayOn,
          onChange: handleBirthdayChange,
        },
        {
          id: "inactive",
          kind: "toggle",
          label: "Inactive Client Alerts",
          subtitle: "Flag clients with no visit in 30+ days",
          icon: Ghost,
          tone: "pink",
          checked: inactiveOn,
          onChange: handleInactiveChange,
        },
      ],
    },
    {
      title: "Booking",
      rows: [
        {
          id: "buffer",
          kind: "nav",
          label: "Buffer Time",
          subtitle: "Gap between appointments",
          icon: Timer,
          tone: "accent",
          value: "Off",
        },
        {
          id: "advance",
          kind: "nav",
          label: "Advance Booking",
          subtitle: "How far ahead clients can book",
          icon: CalendarDays,
          tone: "purple",
          value: "30 days",
        },
        {
          id: "auto-confirm",
          kind: "toggle",
          label: "Auto-confirm Bookings",
          subtitle: "Skip manual approval",
          icon: CheckCircle2,
          tone: "success",
          checked: autoConfirmOn,
          onChange: setAutoConfirmOn,
        },
        {
          id: "cancel-policy",
          kind: "nav",
          label: "Cancellation Policy",
          subtitle: "Minimum notice period",
          icon: Ban,
          tone: "danger",
          value: "24 hours",
        },
      ],
    },
    {
      title: "Payments (Optional)",
      rows: [
        {
          id: "accept-payments",
          kind: "toggle",
          label: "Accept Payments",
          subtitle: "Collect deposits or full payment online",
          icon: CreditCard,
          tone: "success",
          checked: paymentsOn,
          onChange: setPaymentsOn,
        },
        {
          id: "require-deposit",
          kind: "toggle",
          label: "Require Deposit",
          subtitle: "Ask for deposit when booking",
          icon: Wallet,
          tone: "purple",
          checked: depositOn,
          onChange: setDepositOn,
        },
        {
          id: "payment-provider",
          kind: "nav",
          label: "Payment Provider",
          subtitle: "Connect Stripe or Square",
          icon: Link2,
          tone: "indigo",
          value: "Not connected",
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
          subtitle: planSubtitle(profile.selected_plan),
          icon: BarChart3,
          tone: "accent",
          onClick: () => router.push("/dashboard/settings/subscription"),
        },
        {
          id: "password",
          kind: "nav",
          label: "Change Password",
          icon: Lock,
          tone: "purple",
        },
        {
          id: "help",
          kind: "nav",
          label: "Help & Support",
          icon: CircleHelp,
          tone: "warning",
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
        <section className="sp-settings-profile-card" aria-label="Profile">
          <div className="sp-settings-avatar" aria-hidden>
            {initials}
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
          <button
            type="button"
            className="sp-settings-profile-edit"
            onClick={() => router.push("/dashboard/settings/profile")}
          >
            Edit
          </button>
        </section>

        <section className="sp-settings-block">
          <div className="sp-settings-block-head">
            <h2>Booking Link</h2>
          </div>
          <div className="sp-settings-booking-card">
            <div className="sp-settings-booking-url">
              <span className="sp-settings-booking-url-text">
                {bookUrl ? displayBookUrl(bookUrl) : "Set up your booking link"}
              </span>
              <button
                type="button"
                className={
                  copied
                    ? "sp-settings-copy-btn is-copied"
                    : "sp-settings-copy-btn"
                }
                onClick={() => {
                  void handleCopyLink();
                }}
                disabled={!bookUrl}
              >
                {copied ? "Copied!" : "Copy"}
              </button>
            </div>
            <div className="sp-settings-share-row">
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
                className="sp-settings-share-btn"
                onClick={handlePreviewBookingPage}
                disabled={!bookUrl}
              >
                <Eye size={14} strokeWidth={1.85} aria-hidden />
                Preview
              </button>
            </div>
          </div>
        </section>

        {sections.map((section) => (
          <section key={section.title} className="sp-settings-block">
            <div className="sp-settings-block-head">
              <h2>{section.title}</h2>
            </div>
            <ul className="sp-settings-list">
              {section.rows.map((row) => (
                <li key={row.id}>
                  <SettingsRowView row={row} />
                </li>
              ))}
            </ul>
          </section>
        ))}

        <button
          type="button"
          className="sp-settings-logout"
          onClick={() => {
            void handleLogout();
          }}
        >
          Log Out
        </button>
        <p className="sp-settings-version">SalonPilot v0.1.0</p>
      </div>
    </div>
  );
}
