"use client";

import type { MouseEvent } from "react";

import { LandingButton } from "@/components/landing/LandingButton";
import { scrollToLandingHash } from "@/components/landing/scrollToLandingHash";

const NAV_LINKS = [
  { href: "#how", label: "How it works" },
  { href: "#features", label: "Features" },
  { href: "#pricing", label: "Pricing" },
  { href: "#quote", label: "Stories" },
] as const;

function onNavClick(event: MouseEvent<HTMLAnchorElement>, href: string) {
  if (!href.startsWith("#")) {
    return;
  }
  event.preventDefault();
  scrollToLandingHash(href);
}

export function LandingNav() {
  return (
    <nav className="lp-nav" aria-label="Primary">
      <div className="lp-nav-inner">
        <a
          href="#top"
          className="lp-logo"
          onClick={(event) => onNavClick(event, "#top")}
        >
          Salonpilot
        </a>
        <div className="lp-nav-links">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={(event) => onNavClick(event, link.href)}
            >
              {link.label}
            </a>
          ))}
        </div>
        <div className="lp-nav-actions">
          <LandingButton href="/auth/login" variant="ghost" size="sm">
            Log in
          </LandingButton>
          <LandingButton href="/auth/signup" size="sm">
            Book a demo
          </LandingButton>
        </div>
      </div>
    </nav>
  );
}
