"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { BrandLogoIcon } from "@/components/brand/BrandLogoIcon";
import { SchemeIconToggle } from "@/components/theme/SchemeIconToggle";

import "./landing.css";

type Theme = "dark" | "light";

const TOTAL_SLIDES = 5;

function BookingIcon() {
  return (
    <svg
      className="lp-illus lp-book-logo"
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient
          id="lp-book-blue"
          x1="0"
          y1="0"
          x2="120"
          y2="120"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#40C4FF" />
          <stop offset="100%" stopColor="#0D84C8" />
        </linearGradient>
        <linearGradient
          id="lp-book-card"
          x1="18"
          y1="28"
          x2="92"
          y2="98"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#e8f6ff" />
        </linearGradient>
        <linearGradient
          id="lp-book-spark"
          x1="84"
          y1="22"
          x2="108"
          y2="46"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#66d0ff" />
          <stop offset="100%" stopColor="#2AABEE" />
        </linearGradient>
        <filter id="lp-book-card-shadow" x="-10%" y="-10%" width="120%" height="130%">
          <feDropShadow
            dx="0"
            dy="3"
            stdDeviation="4"
            floodColor="#0a6aaa"
            floodOpacity="0.25"
          />
        </filter>
        <filter id="lp-book-spark-glow">
          <feGaussianBlur stdDeviation="2.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <g className="lp-book-card" filter="url(#lp-book-card-shadow)">
        <rect
          x="18"
          y="28"
          width="74"
          height="68"
          rx="10"
          fill="url(#lp-book-card)"
          stroke="#2AABEE"
          strokeOpacity="0.18"
          strokeWidth="1.5"
        />
      </g>

      <rect x="18" y="28" width="74" height="20" rx="10" fill="#2AABEE" className="lp-book-card" />
      <rect x="18" y="38" width="74" height="10" fill="#2AABEE" className="lp-book-card" />

      <circle className="lp-book-dp1" cx="32" cy="38" r="2.5" fill="white" fillOpacity="0.9" />
      <circle className="lp-book-dp2" cx="55" cy="38" r="2.5" fill="white" fillOpacity="0.9" />
      <circle className="lp-book-dp3" cx="78" cy="38" r="2.5" fill="white" fillOpacity="0.9" />

      <line
        className="lp-book-ln1"
        x1="28"
        y1="60"
        x2="68"
        y2="60"
        stroke="#2AABEE"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <line
        className="lp-book-ln2"
        x1="28"
        y1="71"
        x2="58"
        y2="71"
        stroke="#2AABEE"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeOpacity="0.55"
      />
      <line
        className="lp-book-ln3"
        x1="28"
        y1="82"
        x2="50"
        y2="82"
        stroke="#2AABEE"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeOpacity="0.3"
      />

      <g className="lp-book-badge">
        <circle cx="79" cy="83" r="14" fill="url(#lp-book-blue)" />
        <path
          className="lp-book-chk"
          d="M71 83 L76.5 89 L87 77"
          stroke="white"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>

      <g className="lp-book-spark" filter="url(#lp-book-spark-glow)">
        <g className="lp-book-spark-inner">
          <circle
            className="lp-book-ring"
            cx="96"
            cy="34"
            r="13"
            stroke="#2AABEE"
            strokeWidth="1.2"
            strokeOpacity="0.45"
            fill="none"
          />
          <path
            d="M96 22 C96 22 97.5 30 96 34 C94.5 30 96 22 96 22Z"
            fill="url(#lp-book-spark)"
          />
          <path
            d="M96 46 C96 46 94.5 38 96 34 C97.5 38 96 46 96 46Z"
            fill="url(#lp-book-spark)"
          />
          <path
            d="M84 34 C84 34 92 32.5 96 34 C92 35.5 84 34 84 34Z"
            fill="url(#lp-book-spark)"
          />
          <path
            d="M108 34 C108 34 100 35.5 96 34 C100 32.5 108 34 108 34Z"
            fill="url(#lp-book-spark)"
          />
          <path
            d="M88.5 26.5 C88.5 26.5 93.5 31.5 96 34 C93 33 88.5 26.5 88.5 26.5Z"
            fill="#7ad4ff"
            fillOpacity="0.75"
          />
          <path
            d="M103.5 41.5 C103.5 41.5 98.5 36.5 96 34 C99 35 103.5 41.5 103.5 41.5Z"
            fill="#7ad4ff"
            fillOpacity="0.75"
          />
          <path
            d="M103.5 26.5 C103.5 26.5 98.5 31.5 96 34 C99 33 103.5 26.5 103.5 26.5Z"
            fill="#7ad4ff"
            fillOpacity="0.75"
          />
          <path
            d="M88.5 41.5 C88.5 41.5 93.5 36.5 96 34 C93 35 88.5 41.5 88.5 41.5Z"
            fill="#7ad4ff"
            fillOpacity="0.75"
          />
          <circle cx="96" cy="34" r="3.2" fill="#2AABEE" />
        </g>
      </g>
    </svg>
  );
}

function ClientsIcon() {
  return (
    <svg
      className="lp-illus lp-clients-logo"
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient
          id="lp-cli-blue"
          x1="0"
          y1="0"
          x2="120"
          y2="120"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#40C4FF" />
          <stop offset="100%" stopColor="#0D84C8" />
        </linearGradient>
        <linearGradient
          id="lp-cli-card"
          x1="22"
          y1="20"
          x2="98"
          y2="100"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#e8f6ff" />
        </linearGradient>
        <filter id="lp-cli-shadow" x="-15%" y="-15%" width="130%" height="140%">
          <feDropShadow
            dx="0"
            dy="3"
            stdDeviation="4"
            floodColor="#0a6aaa"
            floodOpacity="0.22"
          />
        </filter>
      </defs>

      <g className="lp-cli-back" filter="url(#lp-cli-shadow)">
        <rect
          x="30"
          y="18"
          width="68"
          height="52"
          rx="12"
          fill="url(#lp-cli-card)"
          stroke="#2AABEE"
          strokeOpacity="0.12"
          strokeWidth="1.2"
          transform="rotate(-8 64 44)"
        />
      </g>

      <g className="lp-cli-mid" filter="url(#lp-cli-shadow)">
        <rect
          x="24"
          y="28"
          width="72"
          height="56"
          rx="12"
          fill="url(#lp-cli-card)"
          stroke="#2AABEE"
          strokeOpacity="0.14"
          strokeWidth="1.2"
          transform="rotate(5 60 56)"
        />
      </g>

      <g className="lp-cli-front" filter="url(#lp-cli-shadow)">
        <rect
          x="18"
          y="38"
          width="78"
          height="60"
          rx="14"
          fill="url(#lp-cli-card)"
          stroke="#2AABEE"
          strokeOpacity="0.2"
          strokeWidth="1.5"
        />
        <circle cx="42" cy="68" r="14" fill="url(#lp-cli-blue)" />
        <circle cx="42" cy="64" r="5.5" fill="white" />
        <path
          d="M31 78 C31 72.5 35.5 70 42 70 C48.5 70 53 72.5 53 78"
          fill="white"
        />
        <line
          className="lp-cli-ln1"
          x1="64"
          y1="60"
          x2="86"
          y2="60"
          stroke="#2AABEE"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <line
          className="lp-cli-ln2"
          x1="64"
          y1="70"
          x2="82"
          y2="70"
          stroke="#2AABEE"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeOpacity="0.5"
        />
        <line
          className="lp-cli-ln3"
          x1="64"
          y1="80"
          x2="76"
          y2="80"
          stroke="#2AABEE"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeOpacity="0.28"
        />
      </g>

      <g className="lp-cli-badge">
        <circle cx="90" cy="42" r="13" fill="url(#lp-cli-blue)" />
        <path
          d="M84.5 42.5 L88.5 46.5 L96.5 37.5"
          stroke="white"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="lp-cli-chk"
        />
      </g>
    </svg>
  );
}

function BellIcon() {
  return (
    <svg
      className="lp-illus lp-bell-logo"
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient
          id="lp-bell-blue"
          x1="0"
          y1="0"
          x2="120"
          y2="120"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#40C4FF" />
          <stop offset="100%" stopColor="#0D84C8" />
        </linearGradient>
        <linearGradient
          id="lp-bell-body"
          x1="36"
          y1="24"
          x2="84"
          y2="88"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#e8f6ff" />
        </linearGradient>
        <filter id="lp-bell-shadow" x="-15%" y="-15%" width="130%" height="140%">
          <feDropShadow
            dx="0"
            dy="3"
            stdDeviation="4"
            floodColor="#0a6aaa"
            floodOpacity="0.22"
          />
        </filter>
      </defs>

      <g className="lp-bell-bubble" filter="url(#lp-bell-shadow)">
        <rect
          x="58"
          y="58"
          width="46"
          height="34"
          rx="12"
          fill="url(#lp-bell-body)"
          stroke="#2AABEE"
          strokeOpacity="0.2"
          strokeWidth="1.4"
        />
        <path d="M68 90 L62 100 L78 90 Z" fill="#e8f6ff" />
        <line
          className="lp-bell-sms1"
          x1="68"
          y1="70"
          x2="92"
          y2="70"
          stroke="#2AABEE"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <line
          className="lp-bell-sms2"
          x1="68"
          y1="80"
          x2="86"
          y2="80"
          stroke="#2AABEE"
          strokeWidth="3"
          strokeLinecap="round"
          strokeOpacity="0.45"
        />
      </g>

      <g className="lp-bell-shake" filter="url(#lp-bell-shadow)">
        <path
          d="M42 28 C42 20 58 20 58 28"
          stroke="url(#lp-bell-blue)"
          strokeWidth="4"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M30 72 C30 48 38 36 50 36 C62 36 70 48 70 72 L74 80 L26 80 Z"
          fill="url(#lp-bell-body)"
          stroke="#2AABEE"
          strokeOpacity="0.22"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <rect x="26" y="78" width="48" height="7" rx="3.5" fill="url(#lp-bell-blue)" />
        <circle cx="50" cy="92" r="5" fill="url(#lp-bell-blue)" />
      </g>

      <g className="lp-bell-badge">
        <circle cx="72" cy="30" r="14" fill="#FF4D4F" />
        <circle
          className="lp-bell-ping"
          cx="72"
          cy="30"
          r="14"
          fill="none"
          stroke="#FF4D4F"
          strokeWidth="2"
        />
        <text
          x="72"
          y="35"
          textAnchor="middle"
          fill="white"
          fontSize="13"
          fontWeight="700"
          fontFamily="system-ui, sans-serif"
        >
          2
        </text>
      </g>
    </svg>
  );
}

function PriceIcon() {
  return (
    <svg
      className="lp-illus lp-price-logo"
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient
          id="lp-price-blue"
          x1="0"
          y1="0"
          x2="120"
          y2="120"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#40C4FF" />
          <stop offset="100%" stopColor="#0D84C8" />
        </linearGradient>
        <linearGradient
          id="lp-price-card"
          x1="16"
          y1="22"
          x2="100"
          y2="100"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#e8f6ff" />
        </linearGradient>
        <filter id="lp-price-shadow" x="-15%" y="-15%" width="130%" height="140%">
          <feDropShadow
            dx="0"
            dy="3"
            stdDeviation="4"
            floodColor="#0a6aaa"
            floodOpacity="0.22"
          />
        </filter>
      </defs>

      <g className="lp-price-card" filter="url(#lp-price-shadow)">
        <rect
          x="16"
          y="24"
          width="78"
          height="72"
          rx="16"
          fill="url(#lp-price-card)"
          stroke="#2AABEE"
          strokeOpacity="0.2"
          strokeWidth="1.5"
        />
        <rect x="16" y="24" width="78" height="22" rx="16" fill="url(#lp-price-blue)" />
        <rect x="16" y="36" width="78" height="10" fill="url(#lp-price-blue)" />
        <text
          x="55"
          y="41"
          textAnchor="middle"
          fill="white"
          fontSize="11"
          fontWeight="700"
          fontFamily="system-ui, sans-serif"
          letterSpacing="0.5"
        >
          MONTHLY
        </text>
        <g className="lp-price-num">
          <text
            x="55"
            y="78"
            textAnchor="middle"
            fill="url(#lp-price-blue)"
            fontSize="34"
            fontWeight="800"
            fontFamily="system-ui, sans-serif"
          >
            $19
          </text>
        </g>
      </g>

      <g className="lp-price-check1">
        <circle cx="96" cy="48" r="12" fill="url(#lp-price-blue)" />
        <path
          d="M90.5 48.5 L94.5 52.5 L102.5 43.5"
          stroke="white"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <g className="lp-price-check2">
        <circle cx="92" cy="78" r="10" fill="#40C4FF" />
        <path
          d="M87.5 78.5 L90.8 81.8 L97.5 74.2"
          stroke="white"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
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
    icon: <BrandLogoIcon />,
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
    icon: <BookingIcon />,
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
  const [theme, setTheme] = useState<Theme>("light");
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
      <SchemeIconToggle
        className="lp-theme-toggle"
        scheme={theme}
        onToggle={toggleTheme}
      />

      <div
        className="lp-slider"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onMouseDown={onMouseDown}
      >
        <div className="lp-icon-rail">
          <div
            className="lp-icon-track"
            style={{ transform: `translateX(-${current * 100}%)` }}
          >
            {SLIDES.map((slide) => (
              <div key={slide.title} className="lp-icon-pane">
                <div className="lp-icon-area">{slide.icon}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="lp-copy-stack">
          {SLIDES.map((slide, i) => (
            <div
              key={slide.title}
              className={i === current ? "lp-copy is-active" : "lp-copy"}
              aria-hidden={i !== current}
            >
              <h1>{slide.title}</h1>
              <p className="lp-tagline">{slide.tagline}</p>
            </div>
          ))}
        </div>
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
        <Link href="/auth/login" className="lp-cta-btn">
          {isLast ? "Get started — Free" : "Get started"}
        </Link>
      </div>
    </div>
  );
}
