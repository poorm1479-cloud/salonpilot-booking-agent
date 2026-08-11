"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { BrandLogoIcon } from "@/components/brand/BrandLogoIcon";
import { ColorModeToggle } from "@/components/dashboard/shell/ColorModeToggle";
import {
  APPEARANCE_CHANGE_EVENT,
  getStoredColorMode,
  resolveScheme,
  type ResolvedScheme,
} from "@/lib/theme";

import "./landing.css";

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "lp-check"} viewBox="0 0 24 24" aria-hidden>
      <path d="M20 6L9 17l-5-5" />
    </svg>
  );
}

function LogoMark() {
  return (
    <div className="lp-logo-mark" aria-hidden>
      <BrandLogoIcon animated={false} />
    </div>
  );
}

function Logo() {
  return (
    <div className="lp-logo">
      <LogoMark />
      SalonPilot
    </div>
  );
}

const FEATURES = [
  {
    icon: "📅",
    bg: "rgba(42,171,238,0.12)",
    title: "Smart scheduling",
    body: "Day, 3-day, and month views built for how solo stylists actually plan their week.",
  },
  {
    icon: "🔔",
    bg: "rgba(52,199,89,0.12)",
    title: "Automatic reminders",
    body: "SMS and email reminders sent on your schedule. Cut no-shows without lifting a finger.",
  },
  {
    icon: "👥",
    bg: "rgba(175,82,222,0.12)",
    title: "Client CRM",
    body: "Preferences, photos, visit history, and notes — everything you need before they sit down.",
  },
  {
    icon: "💳",
    bg: "rgba(255,159,10,0.12)",
    title: "Payments, optional",
    body: "Accept deposits or full payment online if you want to. Never required to use the app.",
  },
  {
    icon: "🔗",
    bg: "rgba(255,107,107,0.12)",
    title: "Your own booking link",
    body: "A clean, branded booking page clients can use 24/7 — no phone tag required.",
  },
  {
    icon: "✨",
    bg: "linear-gradient(135deg, rgba(124,111,240,0.2), rgba(42,171,238,0.2))",
    title: "AI Assistant",
    body: "Ask about your schedule, draft client messages, or find who's overdue for a visit.",
  },
] as const;

const APPOINTMENTS = [
  {
    bar: "var(--lp-accent)",
    avatar: "#2AABEE",
    initials: "SJ",
    name: "Sarah Johnson",
    service: "Balayage · 120 min",
    time: "10:30 AM",
  },
  {
    bar: "var(--lp-success)",
    avatar: "#34C759",
    initials: "MR",
    name: "Maria Rodriguez",
    service: "Women's Haircut · 45 min",
    time: "1:00 PM",
  },
  {
    bar: "#FF9F0A",
    avatar: "#FF9F0A",
    initials: "JK",
    name: "Jessica Kim",
    service: "Full Color · 90 min",
    time: "3:00 PM",
  },
  {
    bar: "#AF52DE",
    avatar: "#AF52DE",
    initials: "DW",
    name: "Diana West",
    service: "Blowout · 30 min",
    time: "4:45 PM",
  },
] as const;

const CLIENTS = [
  {
    avatar: "#2AABEE",
    initials: "SJ",
    name: "Sarah Johnson",
    meta: "Balayage · 24 visits",
    tag: "VIP",
    tagBg: "rgba(255,214,10,0.15)",
    tagColor: "#FFD60A",
  },
  {
    avatar: "#FF9F0A",
    initials: "JK",
    name: "Jessica Kim",
    meta: "Full Color · 1 visit",
    tag: "NEW",
    tagBg: "rgba(48,209,88,0.15)",
    tagColor: "#30D158",
  },
  {
    avatar: "#FF6B6B",
    initials: "DW",
    name: "Diana West",
    meta: "Blowout · 3 visits",
    tag: "INACTIVE",
    tagBg: "rgba(255,107,107,0.15)",
    tagColor: "#FF6B6B",
  },
] as const;

const PRICING_PLANS = [
  {
    id: "basic",
    name: "Basic",
    description: "Everything you need to run bookings on your own.",
    price: "$15",
    featured: false,
    badge: null as string | null,
    badgeVariant: null as "default" | "premium" | null,
    ctaVariant: "outline" as const,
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
    badgeVariant: "default" as const,
    ctaVariant: "primary" as const,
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
    badgeVariant: "premium" as const,
    ctaVariant: "outline" as const,
    features: [
      { label: "Everything in Plus", dim: false },
      { label: "Dedicated AI phone number", dim: false },
      { label: "AI answers & books calls for you", dim: false },
      { label: "Missed-call follow-up texts", dim: false },
      { label: "Priority support", dim: false },
    ],
  },
] as const;

export function LandingPage() {
  const [scheme, setScheme] = useState<ResolvedScheme>("light");

  useEffect(() => {
    const sync = () => {
      setScheme(resolveScheme(getStoredColorMode()));
    };
    sync();
    window.addEventListener(APPEARANCE_CHANGE_EVENT, sync);
    return () => window.removeEventListener(APPEARANCE_CHANGE_EVENT, sync);
  }, []);

  return (
    <div className="lp-root" data-theme={scheme}>
      <div className="lp-mesh" aria-hidden />
      <div className="lp-noise" aria-hidden />

      <nav className="lp-nav">
        <div className="lp-nav-inner">
          <Logo />
          <div className="lp-nav-links">
            <a href="#features">Features</a>
            <a href="#assistant">AI Assistant</a>
            <a href="#pricing">Pricing</a>
          </div>
          <div className="lp-nav-right">
            <ColorModeToggle />
            <Link className="lp-nav-login" href="/auth/login">
              Log in
            </Link>
            <Link className="lp-btn lp-btn-primary" href="/auth/signup">
              Get Started
            </Link>
          </div>
        </div>
      </nav>

      <section className="lp-hero">
        <div className="lp-eyebrow">
          <span className="lp-eyebrow-dot" />
          Now with AI Assistant
        </div>
        <h1>
          The all-in-one workspace
          <br />
          for <span className="lp-grad">solo stylists</span>
        </h1>
        <p>
          Booking, reminders, clients, and payments — in one clean tool built
          for stylists who work alone, not for salon chains.
        </p>
        <div className="lp-hero-ctas">
          <Link className="lp-btn lp-btn-primary lp-btn-lg" href="/auth/signup">
            Start free trial
          </Link>
          <a className="lp-btn lp-btn-outline lp-btn-lg" href="#features">
            See how it works →
          </a>
        </div>
        <div className="lp-hero-note">
          No credit card required · From $15/month · Cancel anytime
        </div>
      </section>

      <div className="lp-mockup-wrap">
        <div className="lp-mockup-frame">
          <div className="lp-mockup-topbar" aria-hidden>
            <span />
            <span />
            <span />
          </div>
          <div className="lp-mockup-body">
            <div className="lp-mock-panel">
              <div className="lp-mock-title">Today</div>
              <div className="lp-mock-stat-row">
                <div className="lp-mock-stat">
                  <b className="lp-mock-stat-accent">6</b>
                  <span>Appointments</span>
                </div>
                <div className="lp-mock-stat">
                  <b className="lp-mock-stat-success">4</b>
                  <span>Confirmed</span>
                </div>
              </div>
              <div className="lp-mock-banner">
                <div>
                  <div className="lp-mock-banner-sub">NEXT UP</div>
                  <div className="lp-mock-banner-name">Sarah Johnson</div>
                </div>
                <div className="lp-mock-banner-time">10:30</div>
              </div>
              <div className="lp-mock-calendar-grid" aria-hidden>
                <div className="lp-mock-cal-cell">M</div>
                <div className="lp-mock-cal-cell">T</div>
                <div className="lp-mock-cal-cell is-active">W</div>
                <div className="lp-mock-cal-cell">
                  T
                  <span
                    className="lp-mock-cal-dot"
                    style={{ background: "var(--lp-accent)" }}
                  />
                </div>
                <div className="lp-mock-cal-cell">
                  F
                  <span
                    className="lp-mock-cal-dot"
                    style={{ background: "var(--lp-success)" }}
                  />
                </div>
                <div className="lp-mock-cal-cell">
                  S
                  <span
                    className="lp-mock-cal-dot"
                    style={{ background: "#FF9F0A" }}
                  />
                </div>
                <div className="lp-mock-cal-cell">S</div>
              </div>
            </div>
            <div className="lp-mock-panel">
              <div className="lp-mock-title">Upcoming appointments</div>
              <div className="lp-mock-appts">
                {APPOINTMENTS.map((appt) => (
                  <div key={appt.initials} className="lp-mock-appt">
                    <div
                      className="lp-mock-appt-bar"
                      style={{ background: appt.bar }}
                    />
                    <div
                      className="lp-mock-avatar"
                      style={{ background: appt.avatar }}
                    >
                      {appt.initials}
                    </div>
                    <div className="lp-mock-appt-info">
                      <div className="lp-mock-appt-name">{appt.name}</div>
                      <div className="lp-mock-appt-svc">{appt.service}</div>
                    </div>
                    <div className="lp-mock-appt-time">{appt.time}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="lp-stats-bar">
        <div className="lp-stat-item">
          <b>
            From $15<span className="lp-stat-unit">/mo</span>
          </b>
          <span>Plans that grow with you</span>
        </div>
        <div className="lp-stat-item">
          <b>5 min</b>
          <span>Average setup time</span>
        </div>
        <div className="lp-stat-item">
          <b>0%</b>
          <span>Booking commission</span>
        </div>
        <div className="lp-stat-item">
          <b>24/7</b>
          <span>Online booking link</span>
        </div>
      </div>

      <section className="lp-section" id="features">
        <div className="lp-section-head">
          <div className="lp-section-eyebrow">Everything you need</div>
          <h2>One tool. Zero clutter.</h2>
          <p>
            Stop juggling five different apps. SalonPilot brings booking,
            clients, and reminders into a single, fast workspace.
          </p>
        </div>
        <div className="lp-feature-grid">
          {FEATURES.map((feature) => (
            <div key={feature.title} className="lp-feature-card">
              <div
                className="lp-feature-icon"
                style={{ background: feature.bg }}
                aria-hidden
              >
                {feature.icon}
              </div>
              <h3>{feature.title}</h3>
              <p>{feature.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="lp-section lp-section-tight" id="assistant">
        <div className="lp-spotlight">
          <div className="lp-spotlight-text">
            <div className="lp-section-eyebrow">AI Assistant</div>
            <h3>Your schedule, one message away</h3>
            <p>
              Ask what&apos;s coming up, get a draft reminder written for you,
              or find clients who haven&apos;t booked in a while — all without
              leaving the conversation.
            </p>
            <ul className="lp-spotlight-list">
              <li>
                <CheckIcon /> Instant answers about your day
              </li>
              <li>
                <CheckIcon /> Drafts client messages for you
              </li>
              <li>
                <CheckIcon /> Flags inactive clients automatically
              </li>
            </ul>
          </div>
          <div className="lp-spotlight-visual">
            <div className="lp-spotlight-card">
              <div className="lp-chat-msg is-bot">
                <div className="lp-chat-avatar is-bot" />
                <div className="lp-chat-bubble">
                  Hi! I can check your schedule, summarize clients, or draft
                  messages. What do you need?
                </div>
              </div>
              <div className="lp-chat-msg is-user">
                <div className="lp-chat-avatar is-user" />
                <div className="lp-chat-bubble">
                  Who hasn&apos;t visited in a while?
                </div>
              </div>
              <div className="lp-chat-msg is-bot">
                <div className="lp-chat-avatar is-bot" />
                <div className="lp-chat-bubble">
                  2 clients are inactive 30+ days: Diana West, Olivia Park. Want
                  a win-back message drafted?
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="lp-spotlight is-reverse">
          <div className="lp-spotlight-text">
            <div className="lp-section-eyebrow">Client CRM</div>
            <h3>Know every client before they sit down</h3>
            <p>
              Preferences, allergy notes, before/after photos, and full visit
              history — right where you need it, tap away.
            </p>
            <ul className="lp-spotlight-list">
              <li>
                <CheckIcon /> Auto-tagged VIP and inactive clients
              </li>
              <li>
                <CheckIcon /> Birthday and retention alerts
              </li>
              <li>
                <CheckIcon /> Revenue and visit stats per client
              </li>
            </ul>
          </div>
          <div className="lp-spotlight-visual">
            <div className="lp-spotlight-card">
              {CLIENTS.map((client) => (
                <div key={client.initials} className="lp-client-row">
                  <div
                    className="lp-mock-avatar lp-mock-avatar-lg"
                    style={{ background: client.avatar }}
                  >
                    {client.initials}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div className="lp-client-name">{client.name}</div>
                    <div className="lp-client-meta">{client.meta}</div>
                  </div>
                  <span
                    className="lp-client-tag"
                    style={{
                      background: client.tagBg,
                      color: client.tagColor,
                    }}
                  >
                    {client.tag}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="lp-testimonial">
        <blockquote>
          &ldquo;I switched from three different apps to just SalonPilot. My
          no-shows dropped almost overnight.&rdquo;
        </blockquote>
        <div className="lp-testimonial-author">
          <div className="lp-testimonial-avatar" aria-hidden />
          <div className="lp-testimonial-meta">
            <div className="lp-testimonial-name">Studio Pilar</div>
            <div className="lp-testimonial-role">
              Solo colorist, Los Angeles
            </div>
          </div>
        </div>
      </section>

      <section className="lp-section" id="pricing">
        <div className="lp-section-head">
          <div className="lp-section-eyebrow">Pricing</div>
          <h2>Simple plans that grow with you</h2>
          <p>
            Start with the essentials, add AI when you&apos;re ready. No
            per-booking fees, no surprise upgrades.
          </p>
        </div>
        <div className="lp-pricing-grid">
          {PRICING_PLANS.map((plan) => (
            <div
              key={plan.id}
              className={
                plan.featured
                  ? "lp-pricing-card is-featured"
                  : "lp-pricing-card"
              }
            >
              {plan.badge ? (
                <div
                  className={
                    plan.badgeVariant === "premium"
                      ? "lp-pricing-badge is-premium"
                      : "lp-pricing-badge"
                  }
                >
                  {plan.badge}
                </div>
              ) : null}
              <div className="lp-pricing-tier-name">{plan.name}</div>
              <div className="lp-pricing-tier-desc">{plan.description}</div>
              <div className="lp-pricing-amount">
                {plan.price}
                <span>/month</span>
              </div>
              <div className="lp-pricing-sub">
                Billed monthly · cancel anytime
              </div>
              <ul className="lp-pricing-features">
                {plan.features.map((feature) => (
                  <li
                    key={feature.label}
                    className={feature.dim ? "is-dim" : undefined}
                  >
                    <CheckIcon className="lp-check lp-check-sm" />
                    {feature.label}
                  </li>
                ))}
              </ul>
              <Link
                className={
                  plan.ctaVariant === "primary"
                    ? "lp-btn lp-btn-primary lp-btn-lg lp-btn-block"
                    : "lp-btn lp-btn-outline lp-btn-lg lp-btn-block"
                }
                href="/auth/signup"
              >
                Start free trial
              </Link>
            </div>
          ))}
        </div>
      </section>

      <section className="lp-final-cta">
        <h2>
          Built for stylists who work alone —
          <br />
          not for chains.
        </h2>
        <p>Set up your booking page in 5 minutes. No credit card required.</p>
        <Link className="lp-btn lp-btn-primary lp-btn-lg" href="/auth/signup">
          Get started free
        </Link>
      </section>

      <footer className="lp-footer">
        <div className="lp-footer-inner">
          <div className="lp-footer-brand">
            <Logo />
            <p>
              The all-in-one workspace for solo stylists. Booking, clients, and
              reminders — without the bloat.
            </p>
          </div>
          <div className="lp-footer-cols">
            <div className="lp-footer-col">
              <h4>Product</h4>
              <a href="#features">Features</a>
              <a href="#assistant">AI Assistant</a>
              <a href="#pricing">Pricing</a>
            </div>
            <div className="lp-footer-col">
              <h4>Account</h4>
              <Link href="/auth/login">Log in</Link>
              <Link href="/auth/signup">Sign up</Link>
            </div>
          </div>
        </div>
        <div className="lp-footer-bottom">
          <span>© 2026 SalonPilot. All rights reserved.</span>
          <span>Made for solo stylists.</span>
        </div>
      </footer>
    </div>
  );
}
