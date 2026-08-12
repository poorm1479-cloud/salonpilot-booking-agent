"use client";

import { SettingsCategoryLayout } from "@/components/dashboard/settings/SettingsCategoryLayout";

export function PaymentsSettingsScreen() {
  return (
    <SettingsCategoryLayout title="Payments">
      <section className="sp-settings-block">
        <p className="sp-settings-inline-status">
          Online deposits and payment collection are optional and coming soon.
          Connect Stripe or Square here when it&apos;s ready.
        </p>
      </section>
    </SettingsCategoryLayout>
  );
}
