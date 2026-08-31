import type { ReactNode } from "react";

import { SectionHead } from "@/components/landing/SectionHead";

const FEATURE_ROWS: {
  title: string;
  body: string;
  icon: ReactNode;
}[] = [
  {
    title: "Books straight into your calendar",
    body: "Syncs with the scheduling tool you already use — no double bookings.",
    icon: (
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#FFFDF8"
        strokeWidth="1.8"
      >
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M3 10h18M8 3v4M16 3v4" />
      </svg>
    ),
  },
  {
    title: "Sends confirmations and reminders",
    body: "A text goes out right after booking, and again the day before.",
    icon: (
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#FFFDF8"
        strokeWidth="1.8"
      >
        <path d="M3 5h18M3 12h18M3 19h18" />
      </svg>
    ),
  },
  {
    title: "Knows when to bring in a person",
    body: "Anything unusual gets flagged and passed to your team instead of guessed at.",
    icon: (
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#FFFDF8"
        strokeWidth="1.8"
      >
        <path d="M12 3v6M12 21v-6M4.2 7l5.2 3M14.6 14l5.2 3M4.2 17l5.2-3M14.6 10l5.2-3" />
      </svg>
    ),
  },
];

export function LandingFeatures() {
  return (
    <section className="lp-features" id="features">
      <div className="lp-wrap">
        <SectionHead
          title="Built to sound like your salon"
          description="Not a generic hotline. Salonpilot learns your services, your hours, and how your team actually talks to clients."
        />
        <div className="lp-feature-grid">
          <div className="lp-feature-main">
            <div>
              <h3>Trained on your menu, not a script</h3>
              <p>
                Give it your service list, prices, and a few house rules —
                Salonpilot answers the questions your front desk gets asked ten
                times a day.
              </p>
            </div>
            <div className="lp-arch-mark" aria-hidden />
          </div>
          <div className="lp-feature-list">
            {FEATURE_ROWS.map((row) => (
              <div key={row.title} className="lp-feature-row">
                <div className="lp-ico" aria-hidden>
                  {row.icon}
                </div>
                <div>
                  <h4>{row.title}</h4>
                  <p>{row.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
