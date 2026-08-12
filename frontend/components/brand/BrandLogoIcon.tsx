"use client";

import Image from "next/image";

import "./brand-logo.css";

type BrandLogoIconProps = {
  className?: string;
  /** Kept for API compatibility; favicon mark does not animate. */
  animated?: boolean;
  size?: number;
};

export function BrandLogoIcon({
  className,
  animated = false,
  size = 56,
}: BrandLogoIconProps) {
  return (
    <span
      className={
        className
          ? `sp-brand-logo${animated ? " is-animated" : ""} ${className}`
          : `sp-brand-logo${animated ? " is-animated" : ""}`
      }
      style={{ width: size, height: size }}
      aria-hidden
    >
      <Image
        src="/brand/icon-192.png"
        alt=""
        width={size}
        height={size}
        className="sp-brand-logo-img"
        priority
      />
    </span>
  );
}
