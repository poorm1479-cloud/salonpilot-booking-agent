"use client";

import type { FormEvent } from "react";

import type { SelectedPlan } from "@/lib/profile-api";

type PricingStepProps = {
  selected: SelectedPlan;
  busy: boolean;
  error: string | null;
  onChange: (plan: SelectedPlan) => void;
  onSubmit: () => void;
  onBack: () => void;
};

type PlanCard = {
  id: SelectedPlan;
  name: string;
  price: string;
  priceNote: string;
  badge?: string;
  summary: string;
  features: string[];
  muted?: boolean;
};

const PLANS: PlanCard[] = [
  {
    id: "free",
    name: "Free",
    price: "$0",
    priceNote: "per month",
    summary: "Chat booking and CRM — no AI phone line yet.",
    features: [
      "Chat booking",
      "CRM + calendar",
      "Service import (all methods)",
      "Self-serve support",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    price: "~$59",
    priceNote: "per month",
    badge: "Recommended",
    summary: "AI answers your phone and books for you. 7-day free trial.",
    features: [
      "1 dedicated AI phone number",
      "~800 call minutes / month",
      "Overage ~$0.10 / min (keeps answering)",
      "AI call answering + spam filter",
      "No-show reminders",
      "Priority support",
    ],
  },
  {
    id: "salon",
    name: "Salon",
    price: "~$99+",
    priceNote: "per month",
    badge: "Coming soon",
    muted: true,
    summary: "For owners with staff numbers and a shared calendar.",
    features: [
      "Multiple numbers (per staff)",
      "~2,000 shared minutes / month",
      "Team seats + shared calendar",
      "Overage ~$0.08 / min",
      "Dedicated onboarding",
    ],
  },
];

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

  return (
    <form className="auth-form auth-form-sticky" onSubmit={handleSubmit}>
      <div className="onboarding-form-scroll">
        <header className="auth-form-header">
          <h2 className="auth-title">Choose your plan</h2>
          <div className="auth-subtitle">
            Start free anytime. Voice is optional — pick Pro when you want the
            AI phone line. No card required to finish setup.
          </div>
        </header>

        {error ? <p className="auth-error">{error}</p> : null}

        <div className="onboarding-pricing-list" role="radiogroup" aria-label="Plans">
          {PLANS.map((plan) => {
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
                    : plan.muted
                      ? "onboarding-pricing-card is-muted"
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
                    <span className="onboarding-pricing-amount">{plan.price}</span>
                    <span className="onboarding-pricing-period">
                      {plan.priceNote}
                    </span>
                  </div>
                </div>
                <p className="onboarding-pricing-summary">{plan.summary}</p>
                <ul className="onboarding-pricing-features">
                  {plan.features.map((feature) => (
                    <li key={feature}>{feature}</li>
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
            : selected === "free"
              ? "Continue with Free"
              : selected === "pro"
                ? "Continue with Pro"
                : "Continue with Salon"}
        </button>
      </div>
    </form>
  );
}
