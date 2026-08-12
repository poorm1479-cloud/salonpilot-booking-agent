"use client";

import { Clock3, Home, Scissors } from "lucide-react";
import { useRouter } from "next/navigation";

import { SettingsCategoryLayout } from "@/components/dashboard/settings/SettingsCategoryLayout";
import { SettingsRowList } from "@/components/dashboard/settings/settings-ui";
import { useSettingsSummaries } from "@/components/dashboard/settings/useSettingsSummaries";

export function SalonSettingsScreen() {
  const router = useRouter();
  const { businessInfoSummary, hoursSummary, servicesSummary } =
    useSettingsSummaries();

  return (
    <SettingsCategoryLayout title="Your Salon">
      <section className="sp-settings-block">
        <SettingsRowList
          rows={[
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
              tone: "muted",
              onClick: () => router.push("/dashboard/settings/hours"),
            },
            {
              id: "services",
              kind: "nav",
              label: "Services",
              subtitle: servicesSummary,
              icon: Scissors,
              tone: "accent",
              onClick: () => router.push("/dashboard/settings/services"),
            },
          ]}
        />
      </section>
    </SettingsCategoryLayout>
  );
}
