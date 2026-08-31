export const THEME_STORAGE_KEY = "salonpilot-theme-v2";
export const COLOR_MODE_STORAGE_KEY = "salonpilot-color-mode-v2";

export const THEME_IDS = [
  "signal-blue",
  "warm-luxury",
  "modern-sage",
  "soft-rose",
  "modern-black",
] as const;

export const COLOR_MODE_IDS = ["light", "dark", "system"] as const;

export type ThemeId = (typeof THEME_IDS)[number];
export type ColorMode = (typeof COLOR_MODE_IDS)[number];
export type ResolvedScheme = "light" | "dark";

export const DEFAULT_THEME: ThemeId = "signal-blue";
export const DEFAULT_COLOR_MODE: ColorMode = "light";

export type ThemeMeta = {
  id: ThemeId;
  label: string;
  description: string;
  swatches: {
    primary: string;
    accent: string;
    bg: string;
  };
};

export type ColorModeMeta = {
  id: ColorMode;
  label: string;
};

export const THEMES: ThemeMeta[] = [
  {
    id: "signal-blue",
    label: "Salon Paper",
    description: "Landing cream, navy & brass",
    swatches: { primary: "#26333B", accent: "#B98A3E", bg: "#F5EFE6" },
  },
  {
    id: "warm-luxury",
    label: "Warm Luxury",
    description: "Warm & high-end",
    swatches: { primary: "#242224", accent: "#C9B272", bg: "#FAF9F7" },
  },
  {
    id: "modern-sage",
    label: "Modern Sage",
    description: "Natural & calm",
    swatches: { primary: "#33423C", accent: "#A7C7B0", bg: "#F7F9F6" },
  },
  {
    id: "soft-rose",
    label: "Soft Rose",
    description: "Soft & feminine",
    swatches: { primary: "#4B2E33", accent: "#E9A8B3", bg: "#FFF7F8" },
  },
  {
    id: "modern-black",
    label: "Modern Black",
    description: "Modern & chic",
    swatches: { primary: "#111111", accent: "#D3BFA3", bg: "#F8F6F2" },
  },
];

export const COLOR_MODES: ColorModeMeta[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
];

export function isThemeId(value: string | null | undefined): value is ThemeId {
  return (
    typeof value === "string" &&
    (THEME_IDS as readonly string[]).includes(value)
  );
}

export function isColorMode(
  value: string | null | undefined,
): value is ColorMode {
  return (
    typeof value === "string" &&
    (COLOR_MODE_IDS as readonly string[]).includes(value)
  );
}

export function normalizeThemeId(value: string | null | undefined): ThemeId {
  // Legacy id from earlier builds → Salon Paper (signal-blue).
  if (value === "premium-navy") {
    return "signal-blue";
  }
  return isThemeId(value) ? value : DEFAULT_THEME;
}

export function normalizeColorMode(
  value: string | null | undefined,
): ColorMode {
  return isColorMode(value) ? value : DEFAULT_COLOR_MODE;
}

export function getStoredTheme(): ThemeId {
  if (typeof window === "undefined") {
    return DEFAULT_THEME;
  }
  try {
    return normalizeThemeId(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

export function getStoredColorMode(): ColorMode {
  if (typeof window === "undefined") {
    return DEFAULT_COLOR_MODE;
  }
  try {
    return normalizeColorMode(
      window.localStorage.getItem(COLOR_MODE_STORAGE_KEY),
    );
  } catch {
    return DEFAULT_COLOR_MODE;
  }
}

export function resolveScheme(mode: ColorMode = getStoredColorMode()): ResolvedScheme {
  if (mode === "light" || mode === "dark") {
    return mode;
  }
  if (typeof window === "undefined") {
    return "light";
  }
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  } catch {
    return "light";
  }
}

export const APPEARANCE_CHANGE_EVENT = "salonpilot-appearance";

export function applyAppearance(options?: {
  themeId?: ThemeId;
  colorMode?: ColorMode;
}): { themeId: ThemeId; colorMode: ColorMode; scheme: ResolvedScheme } {
  const themeId = normalizeThemeId(options?.themeId ?? getStoredTheme());
  const colorMode = normalizeColorMode(
    options?.colorMode ?? getStoredColorMode(),
  );
  const scheme = resolveScheme(colorMode);

  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.setAttribute("data-theme", themeId);
    root.setAttribute("data-color-mode", colorMode);
    root.setAttribute("data-scheme", scheme);
  }

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, themeId);
      window.localStorage.setItem(COLOR_MODE_STORAGE_KEY, colorMode);
    } catch {
      // Ignore quota / private mode failures; DOM still updates.
    }
    window.dispatchEvent(new Event(APPEARANCE_CHANGE_EVENT));
  }

  return { themeId, colorMode, scheme };
}

export function applyTheme(themeId: ThemeId): ThemeId {
  return applyAppearance({ themeId }).themeId;
}

export function applyColorMode(colorMode: ColorMode): ColorMode {
  return applyAppearance({ colorMode }).colorMode;
}

/** Inline bootstrap for root layout — keep in sync with IDs / defaults. */
export const THEME_BOOTSTRAP_SCRIPT = `(function(){try{var tk=${JSON.stringify(
  THEME_STORAGE_KEY,
)};var mk=${JSON.stringify(COLOR_MODE_STORAGE_KEY)};var td=${JSON.stringify(
  DEFAULT_THEME,
)};var md=${JSON.stringify(DEFAULT_COLOR_MODE)};var tids=${JSON.stringify([
  ...THEME_IDS,
])};var mids=${JSON.stringify([
  ...COLOR_MODE_IDS,
])};var t=localStorage.getItem(tk);if(tids.indexOf(t)<0)t=td;var m=localStorage.getItem(mk);if(mids.indexOf(m)<0)m=md;var s=m==="dark"||m==="light"?m:(window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");var r=document.documentElement;r.setAttribute("data-theme",t);r.setAttribute("data-color-mode",m);r.setAttribute("data-scheme",s);}catch(e){var r2=document.documentElement;r2.setAttribute("data-theme",${JSON.stringify(
  DEFAULT_THEME,
)});r2.setAttribute("data-color-mode",${JSON.stringify(
  DEFAULT_COLOR_MODE,
)});r2.setAttribute("data-scheme","light");}})();`;
