"use client";

import type { FormEvent } from "react";

import { PRICING_PLANS } from "@/lib/pricing-plans";
import type { SelectedPlan } from "@/lib/supabase/profile";

type PricingStepProps = {
  selected: SelectedPlan;
  busy: boolean;
  error: string | null;
  onChange: (plan: SelectedPlan) => void;
  onSubmit: () => void;
  onBack: () => void;
};

export function PricingStep({
  selected,
  busy,
  error,
  onChange,
  onSubmit,
  onBack,
}: PricingStepProps) {
  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }

  const selectedPlan = PRICING_PLANS.find((plan) => plan.id === selected);

  return (
    <form className="auth-form auth-form-sticky" onSubmit={handleSubmit}>
      <div className="onboarding-form-scroll">
        <header className="auth-form-header">
          <h2 className="auth-title">Choose your plan</h2>
          <div className="auth-subtitle">
            Start with Basic, add AI when you&apos;re ready. No card required to
            finish setup.
          </div>
        </header>

        {error ? <p className="auth-error">{error}</p> : null}

        <div
          className="onboarding-pricing-list"
          role="radiogroup"
          aria-label="Plans"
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
                disabled={busy}
                onClick={() => onChange(plan.id)}
              >
                <div className="onboarding-pricing-card-top">
                  <div className="onboarding-pricing-name-row">
                    <span className="onboarding-pricing-name">{plan.name}</span>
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
                    <span className="onboarding-pricing-period">per month</span>
                  </div>
                </div>
                <p className="onboarding-pricing-summary">{plan.description}</p>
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
      </div>

      <div className="auth-form-actions onboarding-sticky-actions onboarding-actions-row">
        <button
          type="button"
          className="auth-btn auth-btn-ghost"
          disabled={busy}
          onClick={onBack}
        >
          Back
        </button>
        <button
          type="submit"
          className="auth-btn auth-btn-primary"
          disabled={busy}
        >
          {busy
            ? "Saving…"
            : `Continue with ${selectedPlan?.name ?? "plan"}`}
        </button>
      </div>
    </form>
  );
}
