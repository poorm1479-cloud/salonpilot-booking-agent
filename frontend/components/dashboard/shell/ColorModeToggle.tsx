"use client";

import { useEffect, useState } from "react";

import { SchemeIconToggle } from "@/components/theme/SchemeIconToggle";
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
    const next =
      resolveScheme(getStoredColorMode()) === "dark" ? "light" : "dark";
    applyColorMode(next);
  }

  return (
    <SchemeIconToggle
      scheme={scheme}
      onToggle={handleToggle}
      className={className}
    />
  );
}
