"use client";

import "./scheme-icon-toggle.css";

export type SchemeIconToggleProps = {
  scheme: "light" | "dark";
  onToggle: () => void;
  className?: string;
};

export function SchemeIconToggle({
  scheme,
  onToggle,
  className,
}: SchemeIconToggleProps) {
  const isDark = scheme === "dark";

  return (
    <button
      type="button"
      className={
        className
          ? `sp-scheme-icon-toggle is-${scheme} ${className}`
          : `sp-scheme-icon-toggle is-${scheme}`
      }
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      aria-pressed={isDark}
      title={isDark ? "Light mode" : "Dark mode"}
      onClick={onToggle}
    >
      <span className="sp-scheme-icon" aria-hidden>
        <svg className="sp-scheme-svg" viewBox="0 0 24 24" fill="none">
          <circle className="sp-scheme-sun-core" cx="12" cy="12" r="5" />
          <g className="sp-scheme-sun-rays">
            <path d="M12 2v2.2" />
            <path d="M12 19.8V22" />
            <path d="M2 12h2.2" />
            <path d="M19.8 12H22" />
            <path d="M4.9 4.9l1.6 1.6" />
            <path d="M17.5 17.5l1.6 1.6" />
            <path d="M19.1 4.9l-1.6 1.6" />
            <path d="M6.5 17.5l-1.6 1.6" />
          </g>
          <path
            className="sp-scheme-moon-path"
            d="M15.8 14.6A6.4 6.4 0 0 1 9.4 8.2 6.2 6.2 0 1 0 15.8 14.6Z"
          />
        </svg>
      </span>
    </button>
  );
}
