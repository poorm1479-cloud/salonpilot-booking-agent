"use client";

import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";

import { scrollToLandingHash } from "@/components/landing/scrollToLandingHash";

type LandingButtonProps = {
  href: string;
  children: ReactNode;
  variant?: "primary" | "ghost";
  size?: "md" | "sm";
  className?: string;
};

export function LandingButton({
  href,
  children,
  variant = "primary",
  size = "md",
  className = "",
}: LandingButtonProps) {
  const classes = [
    "lp-btn",
    variant === "primary" ? "lp-btn-primary" : "lp-btn-ghost",
    size === "sm" ? "lp-btn-sm" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  const isHash = href.startsWith("#");

  if (isHash) {
    return (
      <a
        href={href}
        className={classes}
        onClick={(event: MouseEvent<HTMLAnchorElement>) => {
          event.preventDefault();
          scrollToLandingHash(href);
        }}
      >
        {children}
      </a>
    );
  }

  return (
    <Link href={href} className={classes}>
      {children}
    </Link>
  );
}
