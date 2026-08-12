"use client";

import { Check } from "lucide-react";
import { useEffect, useState } from "react";

import { SettingsCategoryLayout } from "@/components/dashboard/settings/SettingsCategoryLayout";
import { useDashboard } from "@/components/dashboard/shell/DashboardShell";
import {
  normalizeSelectedPlan,
  PRICING_PLANS,
} from "@/lib/pricing-plans";
import {
  ProfileApiError,
  updateSelectedPlan,
  type SelectedPlan,
} from "@/lib/supabase/profile";
import { getSupabase } from "@/lib/supabase/client";

export function SubscriptionSettingsScreen() {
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
    <SettingsCategoryLayout title="Subscription">
      <section className="sp-settings-block">
        <div className="sp-settings-block-head">
          <h2>Choose your plan</h2>
        </div>
        {error ? <p className="sp-field-error">{error}</p> : null}
        <div
          className="sp-subscription-plan-list"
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
                    ? "sp-subscription-plan-card is-selected"
                    : "sp-subscription-plan-card"
                }
                disabled={saving}
                onClick={() => {
                  void handleSelect(plan.id);
                }}
              >
                <div className="sp-subscription-plan-card-top">
                  <div className="sp-subscription-plan-name-row">
                    <span className="sp-subscription-plan-name">{plan.name}</span>
                    {isSelected ? (
                      <span className="sp-subscription-plan-selected">
                        <Check size={11} strokeWidth={2.5} aria-hidden />
                        Current
                      </span>
                    ) : plan.badge ? (
                      <span
                        className={
                          plan.badgeVariant === "premium"
                            ? "sp-subscription-plan-badge is-premium"
                            : "sp-subscription-plan-badge"
                        }
                      >
                        {plan.badge}
                      </span>
                    ) : null}
                  </div>
                  <div className="sp-subscription-plan-price">
                    <span className="sp-subscription-plan-amount">
                      {plan.price}
                    </span>
                    <span className="sp-subscription-plan-period">per month</span>
                  </div>
                </div>
                <p className="sp-subscription-plan-summary">{plan.description}</p>
                <ul className="sp-subscription-plan-features">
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
    </SettingsCategoryLayout>
  );
}
