export function AuthBrandHeader() {
  return (
    <div className="auth-brand">
      <div className="auth-brand-mark" aria-hidden>
        <i className="corner tl" />
        <i className="corner tr" />
        <i className="corner bl" />
        <i className="corner br" />
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--auth-ink)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M14.7 6.3a1 1 0 000-1.4l-1.6-1.6a1 1 0 00-1.4 0L3 12v3h3l9.7-9.7z" />
          <path d="M3 21h18" />
        </svg>
      </div>
      <div className="auth-brand-name">SalonPilot</div>
    </div>
  );
}
