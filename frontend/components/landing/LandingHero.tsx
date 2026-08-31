import { LandingButton } from "@/components/landing/LandingButton";
import { PhoneMockup } from "@/components/landing/PhoneMockup";

const STATS = [
  { num: "24/7", label: "Someone always picks up" },
  { num: "90 sec", label: "Average time to book" },
  { num: "0", label: "Calls sent to voicemail" },
] as const;

export function LandingHero() {
  return (
    <header className="lp-hero">
      <div className="lp-wrap lp-hero-grid">
        <div className="lp-hero-copy">
          <h1>
            Every call,
            <br />
            answered.
          </h1>
          <p className="lp-lead">
            Salonpilot picks up for your salon around the clock — booking
            appointments, answering questions, and sounding like your front
            desk, not a robot.
          </p>
          <div className="lp-hero-cta">
            <LandingButton href="/auth/signup">Book a demo</LandingButton>
            <LandingButton href="#how" variant="ghost">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden
              >
                <path d="M6 4L20 12L6 20V4Z" fill="currentColor" />
              </svg>
              Hear a sample call
            </LandingButton>
          </div>
          <div className="lp-stat-row">
            {STATS.map((stat) => (
              <div key={stat.label} className="lp-stat">
                <div className="lp-num">{stat.num}</div>
                <div className="lp-label">{stat.label}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="lp-hero-visual">
          <div
            className="lp-hero-photo"
            role="img"
            aria-label="Salon receptionist at the front desk"
          />
          <PhoneMockup />
        </div>
      </div>
    </header>
  );
}
