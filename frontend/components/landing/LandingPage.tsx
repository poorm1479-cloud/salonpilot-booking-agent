"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

import "./landing.css";

type Theme = "dark" | "light";

const TOTAL_SLIDES = 5;

function ScissorsIcon() {
  return (
    <svg viewBox="0 0 70 70" fill="none" aria-hidden>
      <g className="lp-scissors-left">
        <line
          x1="30"
          y1="18"
          x2="42"
          y2="42"
          stroke="white"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <line
          x1="42"
          y1="42"
          x2="48"
          y2="56"
          stroke="white"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <ellipse
          cx="50"
          cy="60"
          rx="6"
          ry="7"
          fill="none"
          stroke="white"
          strokeWidth="2.5"
        />
      </g>
      <g className="lp-scissors-right">
        <line
          x1="40"
          y1="18"
          x2="28"
          y2="42"
          stroke="white"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <line
          x1="28"
          y1="42"
          x2="22"
          y2="56"
          stroke="white"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <ellipse
          cx="20"
          cy="60"
          rx="6"
          ry="7"
          fill="none"
          stroke="white"
          strokeWidth="2.5"
        />
      </g>
      <circle
        cx="35"
        cy="38"
        r="3.5"
        fill="#2AABEE"
        stroke="white"
        strokeWidth="2"
      />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg viewBox="0 0 70 70" fill="none" aria-hidden>
      <rect
        x="10"
        y="16"
        width="50"
        height="44"
        rx="4"
        stroke="white"
        strokeWidth="2.5"
        fill="none"
      />
      <line x1="10" y1="28" x2="60" y2="28" stroke="white" strokeWidth="2" />
      <line
        x1="24"
        y1="12"
        x2="24"
        y2="20"
        stroke="white"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <line
        x1="46"
        y1="12"
        x2="46"
        y2="20"
        stroke="white"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <rect
        className="lp-cal-d1"
        x="17"
        y="33"
        width="8"
        height="7"
        rx="2"
        fill="white"
        opacity="0"
      />
      <rect
        className="lp-cal-d2"
        x="31"
        y="33"
        width="8"
        height="7"
        rx="2"
        fill="white"
        opacity="0"
      />
      <rect
        className="lp-cal-d3"
        x="45"
        y="33"
        width="8"
        height="7"
        rx="2"
        fill="white"
        opacity="0"
      />
      <rect
        className="lp-cal-d4"
        x="17"
        y="45"
        width="8"
        height="7"
        rx="2"
        fill="white"
        opacity="0"
      />
      <rect
        className="lp-cal-d5"
        x="31"
        y="45"
        width="8"
        height="7"
        rx="2"
        fill="white"
        opacity="0.3"
      />
    </svg>
  );
}

function ClientsIcon() {
  return (
    <svg viewBox="0 0 70 70" fill="none" aria-hidden>
      <g className="lp-stack-1">
        <rect
          x="13"
          y="20"
          width="44"
          height="14"
          rx="4"
          fill="white"
          opacity="0.35"
        />
      </g>
      <g className="lp-stack-2">
        <rect
          x="13"
          y="30"
          width="44"
          height="14"
          rx="4"
          fill="white"
          opacity="0.6"
        />
        <circle cx="24" cy="37" r="4" fill="#2AABEE" opacity="0.6" />
        <line
          x1="32"
          y1="37"
          x2="50"
          y2="37"
          stroke="#2AABEE"
          strokeWidth="2"
          strokeLinecap="round"
          opacity="0.5"
        />
      </g>
      <g className="lp-stack-3">
        <rect
          x="13"
          y="40"
          width="44"
          height="16"
          rx="4"
          fill="white"
          opacity="0.95"
        />
        <circle cx="24" cy="48" r="4.5" fill="#2AABEE" />
        <line
          x1="33"
          y1="46"
          x2="50"
          y2="46"
          stroke="#2AABEE"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <line
          x1="33"
          y1="51"
          x2="44"
          y2="51"
          stroke="#2AABEE"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.5"
        />
      </g>
    </svg>
  );
}

function BellIcon() {
  return (
    <svg viewBox="0 0 70 70" fill="none" aria-hidden>
      <g className="lp-bell-icon">
        <path d="M24 40 C24 26 46 26 46 40 L48 48 L22 48 Z" fill="white" />
        <path
          d="M30 26 C30 20 40 20 40 26"
          stroke="white"
          strokeWidth="2.5"
          fill="none"
          strokeLinecap="round"
        />
        <rect x="20" y="48" width="30" height="4" rx="2" fill="white" />
        <circle cx="35" cy="56" r="3" fill="white" />
      </g>
      <circle cx="48" cy="22" r="5" fill="#FF3B30" />
      <text
        x="48"
        y="25"
        textAnchor="middle"
        fill="white"
        fontSize="7"
        fontWeight="700"
        fontFamily="sans-serif"
      >
        2
      </text>
    </svg>
  );
}

function PriceIcon() {
  return (
    <svg viewBox="0 0 70 70" fill="none" aria-hidden>
      <path
        d="M15 20 L50 20 L58 35 L50 50 L15 50 Z"
        fill="white"
        opacity="0.2"
        stroke="white"
        strokeWidth="2"
      />
      <g className="lp-price-num">
        <text
          x="35"
          y="42"
          textAnchor="middle"
          fill="white"
          fontSize="26"
          fontWeight="700"
          fontFamily="sans-serif"
        >
          $19
        </text>
      </g>
    </svg>
  );
}

const SLIDES: {
  title: string;
  tagline: ReactNode;
  icon: ReactNode;
}[] = [
  {
    title: "SalonPilot",
    icon: <ScissorsIcon />,
    tagline: (
      <>
        Everything your chair needs.
        <br />
        <strong>Simple</strong> and <strong>affordable</strong>.
      </>
    ),
  },
  {
    title: "Easy booking",
    icon: <CalendarIcon />,
    tagline: (
      <>
        Clients book online <strong>24/7</strong>.
        <br />
        Your calendar fills itself.
      </>
    ),
  },
  {
    title: "Know every client",
    icon: <ClientsIcon />,
    tagline: (
      <>
        History, notes, preferences —
        <br />
        all in <strong>one profile</strong>.
      </>
    ),
  },
  {
    title: "No more no-shows",
    icon: <BellIcon />,
    tagline: (
      <>
        <strong>Auto reminders</strong> by SMS.
        <br />
        Clients never forget.
      </>
    ),
  },
  {
    title: "$19/month. That's it.",
    icon: <PriceIcon />,
    tagline: (
      <>
        <strong>No hidden fees.</strong>
        <br />
        No surprises. No upsells.
      </>
    ),
  },
];

export function LandingPage() {
  const [current, setCurrent] = useState(0);
  const [theme, setTheme] = useState<Theme>("dark");
  const startX = useRef(0);
  const dragging = useRef(false);

  const goTo = (idx: number) => {
    if (idx < 0 || idx >= TOTAL_SLIDES) return;
    setCurrent(idx);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") goTo(current + 1);
      if (e.key === "ArrowLeft") goTo(current - 1);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [current]);

  useEffect(() => {
    const onMouseUp = (e: MouseEvent) => {
      if (!dragging.current) return;
      dragging.current = false;
      const diff = startX.current - e.clientX;
      if (Math.abs(diff) > 50) {
        goTo(current + (diff > 0 ? 1 : -1));
      }
    };
    document.addEventListener("mouseup", onMouseUp);
    return () => document.removeEventListener("mouseup", onMouseUp);
  }, [current]);

  const onTouchStart = (e: React.TouchEvent) => {
    startX.current = e.touches[0].clientX;
    dragging.current = true;
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (!dragging.current) return;
    dragging.current = false;
    const diff = startX.current - e.changedTouches[0].clientX;
    if (Math.abs(diff) > 50) {
      goTo(current + (diff > 0 ? 1 : -1));
    }
  };

  const onMouseDown = (e: React.MouseEvent) => {
    startX.current = e.clientX;
    dragging.current = true;
    e.preventDefault();
  };

  const toggleTheme = () => {
    setTheme((t) => (t === "dark" ? "light" : "dark"));
  };

  const isLast = current === TOTAL_SLIDES - 1;

  return (
    <div className="lp-root" data-theme={theme}>
      <button
        type="button"
        className="lp-theme-toggle"
        onClick={toggleTheme}
        aria-label="Toggle theme"
      >
        <span aria-hidden>{theme === "dark" ? "☀" : "☾"}</span>
      </button>

      <div
        className="lp-slider"
        style={{ transform: `translateX(-${current * 100}%)` }}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onMouseDown={onMouseDown}
      >
        {SLIDES.map((slide) => (
          <div key={slide.title} className="lp-slide">
            <div className="lp-icon-area">{slide.icon}</div>
            <h1>{slide.title}</h1>
            <p className="lp-tagline">{slide.tagline}</p>
          </div>
        ))}
      </div>

      <div className="lp-dots" role="tablist" aria-label="Slides">
        {SLIDES.map((slide, i) => (
          <button
            key={slide.title}
            type="button"
            className={i === current ? "lp-dot is-active" : "lp-dot"}
            aria-label={`Go to slide ${i + 1}`}
            aria-current={i === current ? "true" : undefined}
            onClick={() => goTo(i)}
          />
        ))}
      </div>

      <div className="lp-cta-area">
        <Link href="/auth/signup" className="lp-cta-btn">
          {isLast ? "Get started — Free" : "Get started"}
        </Link>
      </div>
    </div>
  );
}
