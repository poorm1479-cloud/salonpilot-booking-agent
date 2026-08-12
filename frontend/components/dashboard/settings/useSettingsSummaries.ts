"use client";

import { useEffect, useState } from "react";

import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import { getTenantBusinessInfo } from "@/lib/supabase/ensure-tenant";
import { getOrCreateTenantNotificationSettings } from "@/lib/supabase/notification-settings";
import {
  hoursFromBusinessHoursPayload,
  summarizeBusinessHours,
} from "@/lib/onboarding-hours";
import {
  getBusinessHours,
  getTenantBookLink,
  listTenantServices,
} from "@/lib/http/signup";
import {
  BOOKING_RULES_CHANGE_EVENT,
  DEFAULT_BOOKING_RULES,
  getOrCreateTenantBookingRules,
  summarizeBookingRules,
} from "@/lib/supabase/booking-rules";
import { BOOK_LINK_CHANGE_EVENT } from "@/lib/book-link-slug";

import { getSupabase } from "@/lib/supabase/client";

export type SettingsSummaries = {
  businessInfoSummary: string;
  hoursSummary: string;
  servicesSummary: string;
  bookUrl: string;
  bookingRulesSummary: string;
  notificationsSummary: string;
};

const EMPTY_SUMMARIES: SettingsSummaries = {
  businessInfoSummary: "Loading…",
  hoursSummary: "Loading…",
  servicesSummary: "Loading…",
  bookUrl: "",
  bookingRulesSummary: "Loading…",
  notificationsSummary: "Loading…",
};

function summarizeNotifications(settings: {
  push_enabled: boolean;
  sms_reminders_enabled: boolean;
  email_confirmations_enabled: boolean;
}): string {
  const enabled: string[] = [];
  if (settings.push_enabled) {
    enabled.push("Push");
  }
  if (settings.sms_reminders_enabled) {
    enabled.push("SMS");
  }
  if (settings.email_confirmations_enabled) {
    enabled.push("Email");
  }
  return enabled.length > 0 ? `${enabled.join(", ")} on` : "All off";
}

export function useSettingsSummaries() {
  const supabase = getSupabase();
  const { session, tenantId: bootTenantId } = useDashboard();
  const [summaries, setSummaries] = useState<SettingsSummaries>(EMPTY_SUMMARIES);

  useEffect(() => {
    let cancelled = false;

    async function refreshBookingRulesSummary(tenantId: string | null) {
      if (cancelled || !supabase || !tenantId) {
        return;
      }
      try {
        const rules = await getOrCreateTenantBookingRules(supabase, tenantId);
        if (cancelled) {
          return;
        }
        setSummaries((prev) => ({
          ...prev,
          bookingRulesSummary: summarizeBookingRules(rules),
        }));
      } catch {
        // keep previous summary
      }
    }

    async function load() {
      if (!supabase) {
        if (!cancelled) {
          setSummaries({
            businessInfoSummary: "Unavailable",
            hoursSummary: "Unavailable",
            servicesSummary: "Unavailable",
            bookUrl: "",
            bookingRulesSummary: "Unavailable",
            notificationsSummary: "Unavailable",
          });
        }
        return;
      }

      try {
        const nextTenantId = bootTenantId;
        if (!nextTenantId) {
          if (!cancelled) {
            setSummaries({
              businessInfoSummary: "Not set up",
              hoursSummary: "Not set up",
              servicesSummary: "Not set up",
              bookUrl: "",
              bookingRulesSummary: summarizeBookingRules(DEFAULT_BOOKING_RULES),
              notificationsSummary: "Not set up",
            });
          }
          return;
        }

        const token = session.access_token ?? null;
        const [info, hoursResult, servicesResult, link, notif, rules] =
          await Promise.all([
            getTenantBusinessInfo(supabase, nextTenantId),
            token
              ? getBusinessHours(nextTenantId, token).catch(() => null)
              : Promise.resolve(null),
            token
              ? listTenantServices(nextTenantId, token).catch(() => null)
              : Promise.resolve(null),
            token
              ? getTenantBookLink(nextTenantId, token).catch(() => null)
              : Promise.resolve(null),
            getOrCreateTenantNotificationSettings(supabase, nextTenantId),
            getOrCreateTenantBookingRules(supabase, nextTenantId),
          ]);

        if (cancelled) {
          return;
        }

        const salonName = info.name.trim();
        const activeCount = (servicesResult?.services ?? []).filter(
          (row: { is_active: boolean }) => row.is_active !== false,
        ).length;

        let bookUrl = "";
        if (link?.public_slug) {
          const origin =
            typeof window !== "undefined" ? window.location.origin : "";
          bookUrl = `${origin}/book/${link.public_slug}`;
        }

        setSummaries({
          businessInfoSummary: salonName || "Not set up",
          hoursSummary: hoursResult
            ? summarizeBusinessHours(
                hoursFromBusinessHoursPayload(hoursResult.business_hours),
              )
            : token
              ? "Unavailable"
              : "Sign in required",
          servicesSummary: !servicesResult
            ? token
              ? "Unavailable"
              : "Sign in required"
            : activeCount === 0
              ? "No services yet"
              : `${activeCount} service${activeCount === 1 ? "" : "s"} configured`,
          bookUrl,
          bookingRulesSummary: summarizeBookingRules(rules),
          notificationsSummary: summarizeNotifications(notif),
        });
      } catch {
        if (!cancelled) {
          setSummaries({
            businessInfoSummary: "Couldn't load",
            hoursSummary: "Couldn't load",
            servicesSummary: "Couldn't load",
            bookUrl: "",
            bookingRulesSummary: "Couldn't load",
            notificationsSummary: "Couldn't load",
          });
        }
      }
    }

    void load();

    const onBookingRulesChange = () => {
      void refreshBookingRulesSummary(bootTenantId);
    };
    const onBookLinkChange = () => {
      void load();
    };
    window.addEventListener(BOOKING_RULES_CHANGE_EVENT, onBookingRulesChange);
    window.addEventListener(BOOK_LINK_CHANGE_EVENT, onBookLinkChange);

    return () => {
      cancelled = true;
      window.removeEventListener(BOOKING_RULES_CHANGE_EVENT, onBookingRulesChange);
      window.removeEventListener(BOOK_LINK_CHANGE_EVENT, onBookLinkChange);
    };
  }, [bootTenantId, session.access_token, supabase]);

  return summaries;
}
