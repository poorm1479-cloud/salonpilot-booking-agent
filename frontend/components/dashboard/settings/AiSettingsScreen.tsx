"use client";

import { Bot, PhoneCall } from "lucide-react";
import { useRouter } from "next/navigation";

import { SettingsCategoryLayout } from "@/components/dashboard/settings/SettingsCategoryLayout";
import { SettingsRowList } from "@/components/dashboard/settings/settings-ui";

export function AiSettingsScreen() {
  const router = useRouter();

  return (
    <SettingsCategoryLayout title="AI">
      <section className="sp-settings-block">
        <SettingsRowList
          rows={[
            {
              id: "ai-phone",
              kind: "nav",
              label: "AI Phone Answering",
              subtitle: "Greeting, transfer number, call handling",
              icon: PhoneCall,
              tone: "accent",
              onClick: () => router.push("/dashboard/settings/ai-phone"),
            },
            {
              id: "ai-agent",
              kind: "nav",
              label: "AI Agent",
              subtitle: "Assistant tone and salon knowledge",
              icon: Bot,
              tone: "muted",
              onClick: () => router.push("/dashboard/settings/ai-agent"),
            },
          ]}
        />
      </section>
    </SettingsCategoryLayout>
  );
}
