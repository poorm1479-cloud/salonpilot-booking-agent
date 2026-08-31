import type { ReactNode } from "react";

import { LandingButton } from "@/components/landing/LandingButton";
import { SectionHead } from "@/components/landing/SectionHead";

type Plan = {
  tier: string;
  note: string;
  amount: ReactNode;
  features: string[];
  cta: string;
  featured?: boolean;
  pick?: string;
};

const PLANS: Plan[] = [
  {
    tier: "Solo",
    note: "For a single stylist or a small side business",
    amount: (
      <>
        $59<span> / month</span>
      </>
    ),
    features: [
      "1 phone line, answered 24/7",
      "Booking synced to one calendar",
      "Text confirmations & reminders",
      "Up to 150 calls a month",
    ],
    cta: "Start with Solo",
  },
  {
    tier: "Studio",
    note: "For a full front desk with a team of stylists",
    amount: (
      <>
        $149<span> / month</span>
      </>
    ),
    features: [
      "Up to 4 phone lines",
      "Booking synced to your existing scheduler",
      "Custom greeting & full service menu",
      "Unlimited calls",
      "Missed-call and message alerts by text",
    ],
    cta: "Start with Studio",
    featured: true,
    pick: "Most salons choose this",
  },
  {
    tier: "Multi-location",
    note: "For salon groups running more than one site",
    amount: <>Custom</>,
    features: [
      "Unlimited lines across locations",
      "Per-location greetings & menus",
      "Shared reporting for owners",
      "A rollout specialist to set things up",
    ],
    cta: "Talk to us",
  },
];

export function LandingPricing() {
  return (
    <section className="lp-pricing" id="pricing">
      <div className="lp-wrap">
        <SectionHead
          title="Pricing that fits one chair or twelve"
          description="No per-call fees, no long contracts. Pick the plan that matches how your front desk runs today."
        />
        <div className="lp-price-grid">
          {PLANS.map((plan) => (
            <div
              key={plan.tier}
              className={
                plan.featured ? "lp-price-card is-featured" : "lp-price-card"
              }
            >
              {plan.pick ? <div className="lp-pick">{plan.pick}</div> : null}
              <div className="lp-tier">{plan.tier}</div>
              <div className="lp-tier-note">{plan.note}</div>
              <div className="lp-amount">{plan.amount}</div>
              <ul>
                {plan.features.map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>
              <LandingButton href="/auth/signup" variant="ghost">
                {plan.cta}
              </LandingButton>
            </div>
          ))}
        </div>
        <div className="lp-price-note">
          Every plan includes a 14-day trial. No setup fees.
        </div>
      </div>
    </section>
  );
}
