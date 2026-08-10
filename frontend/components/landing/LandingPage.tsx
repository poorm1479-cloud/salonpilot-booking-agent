"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";

import "./landing.css";

const FAQ_ITEMS = [
  {
    q: "Is there a free trial?",
    a: "Yes — 14 days, no credit card required. You get full access to the Pro plan during the trial so you can try every feature before deciding.",
  },
  {
    q: "Can my clients book without downloading an app?",
    a: "Absolutely. Your book link opens a mobile-optimized web page. Clients just pick a service, choose a time, and confirm — no app download, no account creation required.",
  },
  {
    q: "Can I import my client list from another system?",
    a: "Yes. During onboarding you can upload a CSV or Excel file from Fresha, Vagaro, Square, or any other system. We'll automatically map the columns and import your clients.",
  },
  {
    q: "How does the no-show deposit work?",
    a: "When clients book through your link, they can be asked to hold a card on file. You set the deposit amount and cancellation window. If they no-show, the deposit is automatically charged via Stripe.",
  },
  {
    q: "Is this only for hair stylists?",
    a: "SalonPilot works for any solo beauty professional — hair stylists, barbers, nail techs, estheticians, lash artists. If you're a one-person operation taking appointments, it's built for you.",
  },
  {
    q: "Can I cancel anytime?",
    a: "Yes, no contracts. Cancel from Settings in the app anytime. Your data stays available for 30 days after cancellation in case you change your mind.",
  },
] as const;

const FEATURES: { title: string; body: string; icon: ReactNode }[] = [
  {
    title: "Vertical timeline",
    body: "See your entire day at a glance. No monthly calendar confusion — just today's appointments in a clean scroll.",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
        <rect x="3" y="4" width="18" height="18" rx="2" stroke="#fff" strokeWidth="1.8" />
        <line x1="3" y1="10" x2="21" y2="10" stroke="#fff" strokeWidth="1.8" />
        <line x1="16" y1="2" x2="16" y2="6" stroke="#fff" strokeWidth="1.8" />
        <line x1="8" y1="2" x2="8" y2="6" stroke="#fff" strokeWidth="1.8" />
      </svg>
    ),
  },
  {
    title: "3-second booking",
    body: "Tap an open slot, pick a client, done. Smart conflict detection warns you before you overbook.",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
        <path
          d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"
          stroke="#fff"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    title: "Shareable book link",
    body: "Clients book themselves through your personal link. Put it in your Instagram bio and let bookings come to you.",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
        <path
          d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"
          stroke="#fff"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <path
          d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"
          stroke="#fff"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  {
    title: "AI chat booking",
    body: 'Clients can book via natural language chat. "Can I get a balayage next Tuesday?" — AI handles the rest.',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
        <path
          d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"
          stroke="#fff"
          strokeWidth="1.8"
        />
      </svg>
    ),
  },
  {
    title: "SMS reminders",
    body: "Automatic appointment reminders via text. Reduce no-shows by up to 70% without lifting a finger.",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
        <path
          d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72 12.84 12.84 0 00.7 2.81 2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45 12.84 12.84 0 002.81.7A2 2 0 0122 16.92z"
          stroke="#fff"
          strokeWidth="1.8"
        />
      </svg>
    ),
  },
  {
    title: "No-show protection",
    body: "Optional deposit collection via Stripe. Set your own cancellation policy and let the app enforce it.",
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
        <rect x="1" y="4" width="22" height="16" rx="2" stroke="#fff" strokeWidth="1.8" />
        <line x1="1" y1="10" x2="23" y2="10" stroke="#fff" strokeWidth="1.8" />
      </svg>
    ),
  },
];

function HeroPhoneMock() {
  return (
    <div className="lp-hero-phone">
      <div className="lp-hero-phone-frame">
        <div className="lp-hero-screen">
          <div style={{ padding: "16px 18px" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 20,
              }}
            >
              <div>
                <div style={{ fontSize: 11, color: "#737373" }}>Good morning</div>
                <div style={{ fontSize: 18, fontWeight: 800, color: "#171717" }}>
                  Today, Aug 8
                </div>
              </div>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  background: "#242424",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <line x1="12" y1="5" x2="12" y2="19" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
                  <line x1="5" y1="12" x2="19" y2="12" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
                </svg>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
              <div
                style={{
                  background: "#242424",
                  color: "#fff",
                  padding: "6px 14px",
                  borderRadius: 100,
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                Today
              </div>
              <div
                style={{
                  background: "#E8E5E1",
                  padding: "6px 14px",
                  borderRadius: 100,
                  fontSize: 12,
                  fontWeight: 500,
                  color: "#737373",
                }}
              >
                Tomorrow
              </div>
              <div
                style={{
                  background: "#E8E5E1",
                  padding: "6px 14px",
                  borderRadius: 100,
                  fontSize: 12,
                  fontWeight: 500,
                  color: "#737373",
                }}
              >
                Mon
              </div>
            </div>
            <div
              style={{
                borderLeft: "2px solid #E8E5E1",
                marginLeft: 8,
                paddingLeft: 16,
              }}
            >
              <BookingRow
                time="10:00 AM"
                name="Sarah Kim"
                detail="Balayage · 2h 30m"
                dot="#6F9B7A"
              />
              <div style={{ position: "relative", marginBottom: 16 }}>
                <div
                  style={{
                    position: "absolute",
                    left: -22,
                    top: 4,
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    background: "#E8E5E1",
                    border: "2px solid #fff",
                  }}
                />
                <div style={{ fontSize: 11, color: "#737373", marginBottom: 4 }}>
                  12:30 PM — 1h open
                </div>
                <div
                  style={{
                    background: "#FAF9F7",
                    border: "1.5px dashed #E8E5E1",
                    borderRadius: 12,
                    padding: 12,
                    textAlign: "center",
                  }}
                >
                  <div style={{ fontSize: 12, color: "#aaa" }}>Tap to book</div>
                </div>
              </div>
              <BookingRow
                time="1:30 PM"
                name="Emily Park"
                detail="Highlights · 1h"
                dot="#4A90D9"
              />
              <BookingRow
                time="3:00 PM"
                name="Jessica Lee"
                detail="Blowout · 30m"
                dot="#FF9500"
                last
              />
            </div>
          </div>
          <div
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              background: "#fff",
              borderTop: "1px solid #E8E5E1",
              padding: "8px 0 12px",
              display: "flex",
              justifyContent: "space-around",
            }}
          >
            <TabItem label="Today" active />
            <TabItem label="Clients" />
            <TabItem label="Book Link" />
            <TabItem label="Settings" />
          </div>
        </div>
      </div>
    </div>
  );
}

function BookingRow({
  time,
  name,
  detail,
  dot,
  last = false,
}: {
  time: string;
  name: string;
  detail: string;
  dot: string;
  last?: boolean;
}) {
  return (
    <div style={{ position: "relative", marginBottom: last ? 0 : 16 }}>
      <div
        style={{
          position: "absolute",
          left: -22,
          top: 4,
          width: 10,
          height: 10,
          borderRadius: 5,
          background: dot,
          border: "2px solid #fff",
        }}
      />
      <div style={{ fontSize: 11, color: "#737373", marginBottom: 4 }}>{time}</div>
      <div
        style={{
          background: "#fff",
          border: "1.5px solid #E8E5E1",
          borderRadius: 12,
          padding: 12,
        }}
      >
        <div style={{ fontSize: 14, fontWeight: 600 }}>{name}</div>
        <div style={{ fontSize: 12, color: "#737373" }}>{detail}</div>
      </div>
    </div>
  );
}

function TabItem({ label, active = false }: { label: string; active?: boolean }) {
  return (
    <div style={{ textAlign: "center" }}>
      <div
        style={{
          width: 20,
          height: 20,
          margin: "0 auto",
          borderRadius: 4,
          background: active ? "#242424" : "#E8E5E1",
        }}
      />
      <div
        style={{
          fontSize: 10,
          fontWeight: active ? 600 : 400,
          color: active ? "#171717" : "#737373",
          marginTop: 2,
        }}
      >
        {label}
      </div>
    </div>
  );
}

export function LandingPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <div className="lp-root">
      <nav className="lp-nav" aria-label="Primary">
        <div className="lp-nav-inner">
          <div className="lp-logo">
            Salon<span>Pilot</span>
          </div>
          <div className="lp-nav-links">
            <a href="#features">Features</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
            <Link href="/auth/login">Log in</Link>
            <Link href="/auth/signup" className="lp-btn lp-btn-dark">
              Get started free
            </Link>
          </div>
        </div>
      </nav>

      <section className="lp-hero">
        <div className="lp-hero-badge">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path
              d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"
              stroke="#C98272"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Built for solo stylists
        </div>
        <h1>
          Booking made
          <br />
          radically <span>simple</span>
        </h1>
        <p className="lp-hero-lead">
          The booking app you can use with one hand, mid-service, in 3 seconds.
          Built exclusively for independent salon operators.
        </p>
        <div className="lp-hero-cta">
          <Link href="/auth/signup" className="lp-btn lp-btn-dark lp-btn-lg">
            Start free trial
          </Link>
          <a href="#features" className="lp-btn lp-btn-outline lp-btn-lg">
            See how it works
          </a>
        </div>
        <p className="lp-hero-note">
          No credit card required · Free for 14 days · Cancel anytime
        </p>
        <HeroPhoneMock />
      </section>

      <section className="lp-social" aria-label="Social proof">
        <div className="lp-social-inner">
          <div className="lp-social-stat">
            <div className="lp-num">2,400+</div>
            <div className="lp-label">Solo stylists</div>
          </div>
          <div className="lp-social-stat">
            <div className="lp-num">98%</div>
            <div className="lp-label">Say it&apos;s easier than their last app</div>
          </div>
          <div className="lp-social-stat">
            <div className="lp-num">3 sec</div>
            <div className="lp-label">Average booking time</div>
          </div>
          <div className="lp-social-stat">
            <div className="lp-num">4.9★</div>
            <div className="lp-label">App Store rating</div>
          </div>
        </div>
      </section>

      <section className="lp-features" id="features">
        <div className="lp-section-label">Features</div>
        <h2 className="lp-section-title">
          Everything you need.
          <br />
          Nothing you don&apos;t.
        </h2>
        <p className="lp-section-desc">
          We stripped out every feature that doesn&apos;t help a solo stylist get
          through their day faster.
        </p>
        <div className="lp-features-grid">
          {FEATURES.map((feature) => (
            <div key={feature.title} className="lp-feature-card">
              <div className="lp-feature-icon">{feature.icon}</div>
              <h3>{feature.title}</h3>
              <p>{feature.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="lp-how" id="how">
        <div className="lp-how-inner">
          <div className="lp-section-label">How it works</div>
          <h2 className="lp-section-title">Set up in under 5 minutes</h2>
          <p className="lp-section-desc">
            Paste your Google Business link and we&apos;ll auto-fill your profile.
            You just review and go.
          </p>
          <div className="lp-how-steps">
            <div className="lp-how-step">
              <h3>Paste your link</h3>
              <p>
                Share your Google Business or Yelp URL. We&apos;ll pull your studio
                name, location, hours, and phone automatically.
              </p>
            </div>
            <div className="lp-how-step">
              <h3>Add your services</h3>
              <p>
                Snap a photo of your menu, upload a CSV from your old system, or
                type them in manually.
              </p>
            </div>
            <div className="lp-how-step">
              <h3>Share your book link</h3>
              <p>
                Drop your personal booking link in your Instagram bio, text it to
                regulars, or post it anywhere.
              </p>
            </div>
            <div className="lp-how-step">
              <h3>Start booking</h3>
              <p>
                Appointments flow into your timeline. Manage everything with one
                hand while you work.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="lp-screens" aria-label="App preview">
        <div className="lp-screens-inner">
          <div className="lp-section-label">App preview</div>
          <h2 className="lp-section-title">Designed for the chair</h2>
          <p className="lp-section-desc">
            Every screen is optimized for one-handed use during active service.
          </p>
          <div className="lp-screens-scroll">
            {[
              "Today view",
              "Quick booking",
              "Client list",
              "Book link",
              "Settings",
            ].map((label) => (
              <div key={label} className="lp-screen-item">
                <div className="lp-screen-mock">
                  <div style={{ padding: 14, height: "100%" }}>
                    <div
                      style={{
                        fontSize: 16,
                        fontWeight: 800,
                        color: "#171717",
                        marginBottom: 14,
                      }}
                    >
                      {label}
                    </div>
                    <div
                      style={{
                        background: "#fff",
                        border: "1px solid #E8E5E1",
                        borderRadius: 10,
                        padding: 12,
                        fontSize: 12,
                        color: "#737373",
                        lineHeight: 1.5,
                      }}
                    >
                      Preview of the {label.toLowerCase()} experience — clean,
                      one-handed, built for the chair.
                    </div>
                  </div>
                </div>
                <div className="lp-screen-label">{label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-pricing" id="pricing">
        <div className="lp-pricing-inner">
          <div className="lp-section-label">Pricing</div>
          <h2 className="lp-section-title">
            Simple pricing for
            <br />
            simple people
          </h2>
          <p className="lp-section-desc is-center">
            No hidden fees. No per-booking charges. Just a flat monthly rate that
            pays for itself with one saved no-show.
          </p>
          <div className="lp-pricing-cards">
            <div className="lp-price-card">
              <div className="lp-price-name">Starter</div>
              <div className="lp-price-desc">Everything to get going</div>
              <div className="lp-price-amount">
                $9<small>.99</small>
              </div>
              <div className="lp-price-period">per month</div>
              <ul className="lp-price-features">
                <li>Unlimited bookings</li>
                <li>Vertical timeline view</li>
                <li>Client management</li>
                <li>Shareable book link</li>
                <li>Basic SMS reminders (50/mo)</li>
              </ul>
              <Link
                href="/auth/signup"
                className="lp-btn lp-btn-outline lp-btn-block"
              >
                Start free trial
              </Link>
            </div>
            <div className="lp-price-card is-popular">
              <div className="lp-price-badge">Most popular</div>
              <div className="lp-price-name">Pro</div>
              <div className="lp-price-desc">For the busy stylist</div>
              <div className="lp-price-amount">
                $19<small>.99</small>
              </div>
              <div className="lp-price-period">per month</div>
              <ul className="lp-price-features">
                <li>Everything in Starter</li>
                <li>Unlimited SMS reminders</li>
                <li>AI chat booking</li>
                <li>No-show deposit collection</li>
                <li>Google Calendar sync</li>
                <li>Priority support</li>
              </ul>
              <Link
                href="/auth/signup"
                className="lp-btn lp-btn-dark lp-btn-block"
              >
                Start free trial
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="lp-reviews">
        <div className="lp-reviews-inner">
          <div className="lp-section-label">Reviews</div>
          <h2 className="lp-section-title">Stylists love it</h2>
          <div className="lp-reviews-grid">
            <article className="lp-review-card">
              <div className="lp-review-stars">★★★★★</div>
              <p className="lp-review-text">
                &ldquo;I tried Vagaro, Fresha, and Square. They all felt like they
                were built for big salons with front desk staff. SalonPilot
                actually gets that I&apos;m doing this alone.&rdquo;
              </p>
              <div className="lp-review-author">
                <div className="lp-review-avatar">MR</div>
                <div>
                  <div className="lp-review-name">Maria Rodriguez</div>
                  <div className="lp-review-role">Independent stylist · LA</div>
                </div>
              </div>
            </article>
            <article className="lp-review-card">
              <div className="lp-review-stars">★★★★★</div>
              <p className="lp-review-text">
                &ldquo;The book link changed everything. I just dropped it in my
                Instagram bio and clients started booking themselves. No more DM
                back-and-forth.&rdquo;
              </p>
              <div className="lp-review-author">
                <div className="lp-review-avatar">JK</div>
                <div>
                  <div className="lp-review-name">Jenny Kim</div>
                  <div className="lp-review-role">Suite renter · NYC</div>
                </div>
              </div>
            </article>
            <article className="lp-review-card">
              <div className="lp-review-stars">★★★★★</div>
              <p className="lp-review-text">
                &ldquo;I literally book appointments while I&apos;m blow-drying.
                One hand, three taps, done. That&apos;s what they promised and
                that&apos;s what it actually is.&rdquo;
              </p>
              <div className="lp-review-author">
                <div className="lp-review-avatar">AP</div>
                <div>
                  <div className="lp-review-name">Ashley Park</div>
                  <div className="lp-review-role">Booth renter · Chicago</div>
                </div>
              </div>
            </article>
          </div>
        </div>
      </section>

      <section className="lp-faq" id="faq">
        <div className="lp-faq-inner">
          <div className="lp-section-label">FAQ</div>
          <h2 className="lp-section-title">Common questions</h2>
          <div className="lp-faq-list">
            {FAQ_ITEMS.map((item, index) => {
              const open = openFaq === index;
              return (
                <div key={item.q} className="lp-faq-item">
                  <button
                    type="button"
                    className={open ? "lp-faq-q is-open" : "lp-faq-q"}
                    aria-expanded={open}
                    onClick={() => setOpenFaq(open ? null : index)}
                  >
                    {item.q}
                  </button>
                  <div className={open ? "lp-faq-a is-open" : "lp-faq-a"}>
                    <div className="lp-faq-a-inner">{item.a}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="lp-final-cta" id="signup">
        <h2>
          Ready to simplify
          <br />
          your bookings?
        </h2>
        <p>
          Join thousands of solo stylists who ditched the complex booking apps.
          Set up in 5 minutes, free for 14 days.
        </p>
        <div className="lp-final-actions">
          <Link href="/auth/signup" className="lp-btn lp-btn-on-dark lp-btn-lg">
            Start free trial
          </Link>
        </div>
        <p className="lp-final-note">No credit card required</p>
      </section>

      <footer className="lp-footer">
        <div className="lp-footer-inner">
          <div className="lp-footer-logo">
            Salon<span>Pilot</span>
          </div>
          <div className="lp-footer-links">
            <a href="#features">Features</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
            <Link href="/auth/login">Log in</Link>
            <Link href="/auth/signup">Sign up</Link>
          </div>
          <div className="lp-footer-copy">
            © 2026 SalonPilot. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
}
