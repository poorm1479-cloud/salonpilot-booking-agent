"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

import {
  APPEARANCE_CHANGE_EVENT,
  applyColorMode,
  getStoredColorMode,
  resolveScheme,
  type ResolvedScheme,
} from "@/lib/theme";

type ColorModeToggleProps = {
  className?: string;
};

export function ColorModeToggle({ className }: ColorModeToggleProps) {
  const [scheme, setScheme] = useState<ResolvedScheme>("light");

  useEffect(() => {
    const sync = () => {
      setScheme(resolveScheme(getStoredColorMode()));
    };
    sync();
    window.addEventListener(APPEARANCE_CHANGE_EVENT, sync);
    return () => window.removeEventListener(APPEARANCE_CHANGE_EVENT, sync);
  }, []);

  function handleToggle() {
    const next = resolveScheme(getStoredColorMode()) === "dark" ? "light" : "dark";
    applyColorMode(next);
  }

  const isDark = scheme === "dark";

  return (
    <button
      type="button"
      className={
        className
          ? `sp-scheme-toggle ${className}`
          : "sp-scheme-toggle"
      }
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Light mode" : "Dark mode"}
      onClick={handleToggle}
    >
      {isDark ? (
        <Sun size={18} strokeWidth={2} aria-hidden />
      ) : (
        <Moon size={18} strokeWidth={2} aria-hidden />
      )}
    </button>
  );
}
