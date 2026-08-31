"use client";

import { LandingCta } from "@/components/landing/LandingCta";
import { LandingFeatures } from "@/components/landing/LandingFeatures";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { LandingHero } from "@/components/landing/LandingHero";
import { LandingHow } from "@/components/landing/LandingHow";
import { LandingNav } from "@/components/landing/LandingNav";
import { LandingPricing } from "@/components/landing/LandingPricing";
import { LandingQuote } from "@/components/landing/LandingQuote";

import "./landing.css";

export function LandingPage() {
  return (
    <div className="lp-root" id="top">
      <LandingNav />
      <LandingHero />
      <LandingHow />
      <LandingFeatures />
      <LandingPricing />
      <LandingQuote />
      <LandingCta />
      <LandingFooter />
    </div>
  );
}
