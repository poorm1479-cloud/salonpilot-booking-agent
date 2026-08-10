"use client";

import { useEffect } from "react";

import { applyAppearance, getStoredColorMode } from "@/lib/theme";

/** Keeps data-scheme in sync when OS preference changes and mode is System. */
export function ThemeSync() {
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");

    const sync = () => {
      if (getStoredColorMode() === "system") {
        applyAppearance();
      }
    };

    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  return null;
}
