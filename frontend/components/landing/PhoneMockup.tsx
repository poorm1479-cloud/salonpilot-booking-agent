const OPTIONS = [
  {
    label: "Book an Appointment",
    icon: (
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden
      >
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M3 10h18M8 3v4M16 3v4" />
      </svg>
    ),
  },
  {
    label: "Check Availability",
    icon: (
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v4M12 16h.01" />
      </svg>
    ),
  },
  {
    label: "Salon Information",
    icon: (
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden
      >
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
        <circle cx="12" cy="7" r="4" />
      </svg>
    ),
  },
  {
    label: "More Options",
    icon: (
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden
      >
        <circle cx="5" cy="12" r="1.5" fill="currentColor" />
        <circle cx="12" cy="12" r="1.5" fill="currentColor" />
        <circle cx="19" cy="12" r="1.5" fill="currentColor" />
      </svg>
    ),
  },
] as const;

/** Floating call UI over the salon hero photo (speech bubble + options). */
export function PhoneMockup() {
  return (
    <div className="lp-call-ui" aria-label="Sample AI receptionist call">
      <div className="lp-call-bubble">
        <div className="lp-call-wave" aria-hidden>
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>
        <p>Hi! Thanks for calling Glow Salon. How can I help you today?</p>
      </div>
      {OPTIONS.map((option) => (
        <button key={option.label} type="button" className="lp-call-option">
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  );
}
