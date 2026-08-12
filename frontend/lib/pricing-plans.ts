import type { SelectedPlan } from "@/lib/supabase/profile";

export type PricingFeature = {
  label: string;
  dim: boolean;
};

export type PricingPlan = {
  id: SelectedPlan;
  name: string;
  description: string;
  price: string;
  featured: boolean;
  badge: string | null;
  badgeVariant: "default" | "premium" | null;
  features: PricingFeature[];
};

/** Shared with landing pricing and Settings → Subscription. */
export const PRICING_PLANS: PricingPlan[] = [
  {
    id: "basic",
    name: "Basic",
    description: "Everything you need to run bookings on your own.",
    price: "$15",
    featured: false,
    badge: null,
    badgeVariant: null,
    features: [
      { label: "Unlimited bookings & clients", dim: false },
      { label: "Calendar — Day / 3-day / Month", dim: false },
      { label: "SMS & email reminders", dim: false },
      { label: "Your own booking link", dim: false },
      { label: "AI Assistant", dim: true },
      { label: "AI phone answering", dim: true },
    ],
  },
  {
    id: "plus",
    name: "Plus",
    description:
      "Everything in Basic, plus an AI assistant that works while you cut.",
    price: "$29",
    featured: true,
    badge: "Most popular",
    badgeVariant: "default",
    features: [
      { label: "Everything in Basic", dim: false },
      { label: "AI Assistant (schedule Q&A, drafts)", dim: false },
      { label: "Client tags, photos & retention alerts", dim: false },
      { label: "Optional payments, 0% commission", dim: false },
      { label: "Priority email support", dim: false },
      { label: "AI phone answering", dim: true },
    ],
  },
  {
    id: "premium",
    name: "Premium",
    description:
      "A dedicated AI receptionist that answers calls while you work.",
    price: "$59",
    featured: false,
    badge: "AI phone line",
    badgeVariant: "premium",
    features: [
      { label: "Everything in Plus", dim: false },
      { label: "Dedicated AI phone number", dim: false },
      { label: "AI answers & books calls for you", dim: false },
      { label: "Missed-call follow-up texts", dim: false },
      { label: "Priority support", dim: false },
    ],
  },
];

export function normalizeSelectedPlan(
  plan: string | null | undefined,
): SelectedPlan | null {
  if (plan === "basic" || plan === "plus" || plan === "premium") {
    return plan;
  }
  // Legacy values before migration.
  if (plan === "free") {
    return "basic";
  }
  if (plan === "pro") {
    return "plus";
  }
  if (plan === "salon") {
    return "premium";
  }
  return null;
}

export function planLabel(plan: string | null | undefined): string {
  const normalized = normalizeSelectedPlan(plan);
  if (normalized === "plus") {
    return "Plus · $29/mo";
  }
  if (normalized === "premium") {
    return "Premium · $59/mo";
  }
  if (normalized === "basic") {
    return "Basic · $15/mo";
  }
  return "No plan";
}

export function planSubtitle(plan: string | null | undefined): string {
  const normalized = normalizeSelectedPlan(plan);
  if (normalized === "plus") {
    return "Plus plan · $29/month";
  }
  if (normalized === "premium") {
    return "Premium plan · $59/month";
  }
  if (normalized === "basic") {
    return "Basic plan · $15/month";
  }
  return "Choose a plan";
}

export function planNavLabel(plan: string | null | undefined): string {
  const normalized = normalizeSelectedPlan(plan);
  if (normalized === "plus") {
    return "Plus plan";
  }
  if (normalized === "premium") {
    return "Premium plan";
  }
  if (normalized === "basic") {
    return "Basic plan";
  }
  return "No plan";
}

export function planHasAiAssistant(plan: string | null | undefined): boolean {
  const normalized = normalizeSelectedPlan(plan);
  return normalized === "plus" || normalized === "premium";
}
