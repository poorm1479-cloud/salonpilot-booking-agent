"use client";

import { useId } from "react";

import "./brand-logo.css";

type BrandLogoIconProps = {
  className?: string;
  animated?: boolean;
};

export function BrandLogoIcon({
  className,
  animated = true,
}: BrandLogoIconProps) {
  const uid = useId().replace(/:/g, "");
  const blueId = `sp-brand-blue-${uid}`;
  const bladeId = `sp-brand-blade-${uid}`;
  const ringId = `sp-brand-ring-${uid}`;
  const shadowId = `sp-brand-shadow-${uid}`;

  return (
    <svg
      className={
        className
          ? `sp-brand-logo${animated ? " is-animated" : ""} ${className}`
          : `sp-brand-logo${animated ? " is-animated" : ""}`
      }
      viewBox="90 20 260 370"
      preserveAspectRatio="xMidYMid meet"
      fill="none"
      aria-hidden
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id={blueId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop
            offset="0%"
            stopColor="#66bbff"
            className="sp-brand-grad-a"
          />
          <stop
            offset="100%"
            stopColor="#0055dd"
            className="sp-brand-grad-b"
          />
        </linearGradient>
        <linearGradient id={bladeId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#e8f4ff" />
          <stop offset="100%" stopColor="#c0d8f0" />
        </linearGradient>
        <linearGradient id={ringId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#e0eeff" />
          <stop offset="100%" stopColor="#b8d4f8" />
        </linearGradient>
        <filter id={shadowId} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow
            dx="0"
            dy="3"
            stdDeviation="4"
            floodColor="#0044cc"
            floodOpacity="0.18"
          />
        </filter>
      </defs>

      <path
        d="
          M 210 30
          C 155 28, 100 60, 98 118
          C 96 162, 128 188, 168 204
          C 196 215, 222 222, 234 238
          C 248 256, 238 276, 218 282
          C 196 289, 168 278, 155 260
          L 130 278
          C 148 308, 182 322, 218 320
          C 258 318, 298 294, 300 252
          C 302 212, 272 190, 236 175
          C 210 164, 182 155, 170 138
          C 158 120, 168 98, 192 90
          C 212 83, 236 90, 248 106
          L 272 88
          C 256 56, 234 32, 210 30
          Z
        "
        fill={`url(#${blueId})`}
        filter={`url(#${shadowId})`}
      />

      <path
        d="
          M 240 130
          L 240 348
          L 270 348
          L 270 270
          C 290 272, 340 266, 358 240
          C 376 214, 374 174, 356 150
          C 338 126, 302 126, 270 128
          Z
          M 270 155
          C 295 153, 330 158, 338 180
          C 346 202, 336 230, 310 238
          C 295 243, 270 242, 270 242
          Z
        "
        fill={`url(#${blueId})`}
        filter={`url(#${shadowId})`}
      />

      <g className="sp-brand-scissors">
        <g className="sp-brand-blade-upper">
          {animated ? (
            <animateTransform
              attributeName="transform"
              type="rotate"
              values="0 200 226;20 200 226;0 200 226;0 200 226"
              keyTimes="0;0.18;0.36;1"
              dur="2.2s"
              repeatCount="indefinite"
              calcMode="spline"
              keySplines="0.4 0 0.2 1;0.4 0 0.2 1;0 0 1 1"
            />
          ) : null}
          <path
            d="M 200 226 L 148 146 C 144 140, 146 132, 154 130 C 160 128, 166 132, 170 138 L 200 226 Z"
            fill={`url(#${bladeId})`}
            stroke="#aac8e8"
            strokeWidth="1.5"
          />
          <path
            d="M 200 226 L 155 143 C 152 137, 156 130, 163 129"
            fill="none"
            stroke="#d8ecff"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>

        <g className="sp-brand-blade-lower">
          {animated ? (
            <animateTransform
              attributeName="transform"
              type="rotate"
              values="0 200 226;-20 200 226;0 200 226;0 200 226"
              keyTimes="0;0.18;0.36;1"
              dur="2.2s"
              repeatCount="indefinite"
              calcMode="spline"
              keySplines="0.4 0 0.2 1;0.4 0 0.2 1;0 0 1 1"
            />
          ) : null}
          <path
            d="M 200 226 L 252 146 C 256 140, 254 132, 246 130 C 240 128, 234 132, 230 138 L 200 226 Z"
            fill={`url(#${bladeId})`}
            stroke="#aac8e8"
            strokeWidth="1.5"
          />
          <path
            d="M 200 226 L 245 143 C 248 137, 244 130, 237 129"
            fill="none"
            stroke="#d8ecff"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>

        <path
          d="M 200 226 L 168 296"
          stroke="#c8dff4"
          strokeWidth="12"
          strokeLinecap="round"
        />
        <path
          d="M 200 226 L 232 296"
          stroke="#c8dff4"
          strokeWidth="12"
          strokeLinecap="round"
        />

        <circle
          cx="158"
          cy="320"
          r="20"
          fill="none"
          stroke={`url(#${ringId})`}
          strokeWidth="14"
        />
        <circle
          cx="158"
          cy="320"
          r="27"
          fill="none"
          stroke="#1a6fcc"
          strokeWidth="6"
        />

        <circle
          cx="242"
          cy="320"
          r="20"
          fill="none"
          stroke={`url(#${ringId})`}
          strokeWidth="14"
        />
        <circle
          cx="242"
          cy="320"
          r="27"
          fill="none"
          stroke="#1a6fcc"
          strokeWidth="6"
        />

        <circle
          className="sp-brand-glow"
          cx="200"
          cy="226"
          r="32"
          fill="none"
          stroke="#2288ff"
          strokeWidth="2"
          opacity="0.2"
        />

        <circle
          className="sp-brand-pivot"
          cx="200"
          cy="226"
          r="7"
          fill="#1a7fff"
        />
        <circle cx="200" cy="223" r="2.5" fill="white" opacity="0.7" />
      </g>
    </svg>
  );
}
