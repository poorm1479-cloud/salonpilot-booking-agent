"use client";

import { ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ColorModeToggle } from "@/components/dashboard/shell/ColorModeToggle";
import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import {
  normalizeSelectedPlan,
  PRICING_PLANS,
} from "@/lib/pricing-plans";
import {
  ProfileApiError,
  updateSelectedPlan,
  type SelectedPlan,
} from "@/lib/profile-api";
import { getSupabase } from "@/lib/supabase";

import "@/components/auth/auth.css";

export function SubscriptionSettingsScreen() {
  const router = useRouter();
  const supabase = getSupabase();
  const { profile, session, refreshProfile } = useDashboard();
  const [selected, setSelected] = useState<SelectedPlan>(
    () => normalizeSelectedPlan(profile.selected_plan) ?? "basic",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelected(normalizeSelectedPlan(profile.selected_plan) ?? "basic");
  }, [profile.selected_plan]);

  async function handleSelect(plan: SelectedPlan) {
    if (!supabase || saving || plan === selected) {
      return;
    }
    const previous = selected;
    setSelected(plan);
    setSaving(true);
    setError(null);
    try {
      await updateSelectedPlan(supabase, session.user.id, plan);
      await refreshProfile();
    } catch (err) {
      setSelected(previous);
      setError(
        err instanceof ProfileApiError
          ? err.message
          : "Could not update subscription plan.",
      );
    } finally {
      setSaving(false);
    }
  }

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
          <h1>Subscription</h1>
        </header>
      </div>

      <div className="sp-settings-scroll">
        <section className="sp-settings-block">
          <div className="sp-settings-block-head">
            <h2>Choose your plan</h2>
          </div>
          {error ? <p className="sp-field-error">{error}</p> : null}
          <div
            className="onboarding-pricing-list"
            role="radiogroup"
            aria-label="Subscription plans"
          >
            {PRICING_PLANS.map((plan) => {
              const isSelected = selected === plan.id;
              return (
                <button
                  key={plan.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  className={
                    isSelected
                      ? "onboarding-pricing-card is-selected"
                      : "onboarding-pricing-card"
                  }
                  disabled={saving}
                  onClick={() => {
                    void handleSelect(plan.id);
                  }}
                >
                  <div className="onboarding-pricing-card-top">
                    <div className="onboarding-pricing-name-row">
                      <span className="onboarding-pricing-name">
                        {plan.name}
                      </span>
                      {plan.badge ? (
                        <span className="onboarding-pricing-badge">
                          {plan.badge}
                        </span>
                      ) : null}
                    </div>
                    <div className="onboarding-pricing-price">
                      <span className="onboarding-pricing-amount">
                        {plan.price}
                      </span>
                      <span className="onboarding-pricing-period">
                        per month
                      </span>
                    </div>
                  </div>
                  <p className="onboarding-pricing-summary">
                    {plan.description}
                  </p>
                  <ul className="onboarding-pricing-features">
                    {plan.features.map((feature) => (
                      <li
                        key={feature.label}
                        className={feature.dim ? "is-dim" : undefined}
                      >
                        {feature.label}
                      </li>
                    ))}
                  </ul>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
