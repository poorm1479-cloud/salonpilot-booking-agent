import type { BusinessHoursPayload } from "@shared/services";

export type DayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export type DayHoursRow = {
  closed: boolean;
  open: string;
  close: string;
};

export const DAY_LABELS: { key: DayKey; label: string }[] = [
  { key: "mon", label: "Mon" },
  { key: "tue", label: "Tue" },
  { key: "wed", label: "Wed" },
  { key: "thu", label: "Thu" },
  { key: "fri", label: "Fri" },
  { key: "sat", label: "Sat" },
  { key: "sun", label: "Sun" },
];

const DAY_ALIAS: Record<string, DayKey> = {
  mon: "mon",
  monday: "mon",
  tue: "tue",
  tues: "tue",
  tuesday: "tue",
  wed: "wed",
  wednesday: "wed",
  thu: "thu",
  thur: "thu",
  thurs: "thu",
  thursday: "thu",
  fri: "fri",
  friday: "fri",
  sat: "sat",
  saturday: "sat",
  sun: "sun",
  sunday: "sun",
};

export function defaultHours(): Record<DayKey, DayHoursRow> {
  return {
    mon: { closed: false, open: "09:00", close: "17:00" },
    tue: { closed: false, open: "09:00", close: "17:00" },
    wed: { closed: false, open: "09:00", close: "17:00" },
    thu: { closed: false, open: "09:00", close: "17:00" },
    fri: { closed: false, open: "09:00", close: "17:00" },
    sat: { closed: true, open: "10:00", close: "16:00" },
    sun: { closed: true, open: "10:00", close: "16:00" },
  };
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function toHhMm(hours: number, minutes: number): string {
  return `${pad2(hours)}:${pad2(minutes)}`;
}

function parseClockToken(raw: string): string | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/\s+/g, " ");
  const match = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(cleaned);
  if (!match) {
    return null;
  }
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? "0");
  const meridiem = match[3];
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    return null;
  }
  if (minute < 0 || minute > 59 || hour < 0 || hour > 23) {
    return null;
  }
  if (meridiem) {
    if (hour < 1 || hour > 12) {
      return null;
    }
    if (meridiem === "am") {
      hour = hour === 12 ? 0 : hour;
    } else {
      hour = hour === 12 ? 12 : hour + 12;
    }
  }
  return toHhMm(hour, minute);
}

function parseDayRange(raw: string): DayHoursRow | null {
  const value = raw.trim();
  if (!value) {
    return null;
  }
  if (/closed|off/i.test(value)) {
    return { closed: true, open: "09:00", close: "17:00" };
  }

  // Prefer the first open range if multiple segments exist.
  const firstRange = value.split(",")[0]?.trim() ?? value;
  const parts = firstRange
    .split(/\s*(?:–|-|—|to)\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 2) {
    return null;
  }
  const open = parseClockToken(parts[0]);
  const close = parseClockToken(parts[1]);
  if (!open || !close || open >= close) {
    return null;
  }
  return { closed: false, open, close };
}

function resolveDayKey(raw: string): DayKey | null {
  const key = raw.trim().toLowerCase().replace(/\./g, "");
  return DAY_ALIAS[key] ?? null;
}

function applyParsedDay(
  hours: Record<DayKey, DayHoursRow>,
  dayKey: DayKey,
  dayValue: DayHoursRow,
): void {
  hours[dayKey] = dayValue;
}

/** Google Places weekday_text: "Monday: 9:00 AM – 5:00 PM" */
export function hoursFromWeekdayText(
  weekdayText: string[] | null | undefined,
): Record<DayKey, DayHoursRow> | null {
  if (!weekdayText || weekdayText.length === 0) {
    return null;
  }
  const hours = defaultHours();
  let matched = 0;
  for (const line of weekdayText) {
    const split = line.split(":");
    if (split.length < 2) {
      continue;
    }
    const dayKey = resolveDayKey(split[0] ?? "");
    if (!dayKey) {
      continue;
    }
    const rest = split.slice(1).join(":").trim();
    const parsed = parseDayRange(rest);
    if (!parsed) {
      continue;
    }
    applyParsedDay(hours, dayKey, parsed);
    matched += 1;
  }
  return matched > 0 ? hours : null;
}

/**
 * Salon profile business_hours may be:
 * - {"Monday": "9:00 AM - 5:00 PM"}
 * - {"mon": "09:00-17:00"}
 * - {"mon": "Closed"}
 */
export function hoursFromProfileMap(
  map: Record<string, string> | null | undefined,
): Record<DayKey, DayHoursRow> | null {
  if (!map) {
    return null;
  }
  const hours = defaultHours();
  let matched = 0;
  for (const [rawKey, rawValue] of Object.entries(map)) {
    const dayKey = resolveDayKey(rawKey);
    if (!dayKey) {
      continue;
    }
    const parsed = parseDayRange(String(rawValue ?? ""));
    if (!parsed) {
      continue;
    }
    applyParsedDay(hours, dayKey, parsed);
    matched += 1;
  }
  return matched > 0 ? hours : null;
}

export function hoursFromEnrichment(input: {
  weekdayText?: string[] | null;
  profileHours?: Record<string, string> | null;
}): Record<DayKey, DayHoursRow> {
  return (
    hoursFromWeekdayText(input.weekdayText) ??
    hoursFromProfileMap(input.profileHours) ??
    defaultHours()
  );
}

export function toBusinessHoursPayload(
  hours: Record<DayKey, DayHoursRow>,
): BusinessHoursPayload {
  return Object.fromEntries(
    DAY_LABELS.map(({ key }) => {
      const day = hours[key];
      if (day.closed) {
        return [key, null];
      }
      return [key, { open: day.open, close: day.close }];
    }),
  );
}

/** Load editor state from tenants.business_hours JSONB (API payload shape). */
export function hoursFromBusinessHoursPayload(
  payload: Record<string, unknown> | null | undefined,
): Record<DayKey, DayHoursRow> {
  const hours = defaultHours();
  if (!payload || typeof payload !== "object") {
    return hours;
  }

  let matched = 0;
  for (const { key } of DAY_LABELS) {
    if (!(key in payload)) {
      continue;
    }
    const entry = payload[key];
    if (entry === null) {
      hours[key] = { closed: true, open: "09:00", close: "17:00" };
      matched += 1;
      continue;
    }
    if (typeof entry === "string") {
      const parsed = parseDayRange(entry);
      if (parsed) {
        hours[key] = parsed;
        matched += 1;
      }
      continue;
    }
    if (typeof entry === "object") {
      const row = entry as Record<string, unknown>;
      if (row.closed === true) {
        hours[key] = { closed: true, open: "09:00", close: "17:00" };
        matched += 1;
        continue;
      }
      const open =
        typeof row.open === "string" ? parseClockToken(row.open) : null;
      const close =
        typeof row.close === "string" ? parseClockToken(row.close) : null;
      if (open && close && open < close) {
        hours[key] = { closed: false, open, close };
        matched += 1;
      }
    }
  }

  return matched > 0 ? hours : defaultHours();
}

function formatClock12(hhmm: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) {
    return hhmm;
  }
  let hour = Number(match[1]);
  const minute = match[2];
  if (!Number.isFinite(hour) || hour < 0 || hour > 23) {
    return hhmm;
  }
  const meridiem = hour >= 12 ? "PM" : "AM";
  hour = hour % 12;
  if (hour === 0) {
    hour = 12;
  }
  return minute === "00" ? `${hour}:00 ${meridiem}` : `${hour}:${minute} ${meridiem}`;
}

/** Compact subtitle for Settings hub, e.g. "Mon–Fri · 9:00 AM – 5:00 PM". */
export function summarizeBusinessHours(
  hours: Record<DayKey, DayHoursRow>,
): string {
  const openDays = DAY_LABELS.filter(({ key }) => !hours[key].closed);
  if (openDays.length === 0) {
    return "No open days set";
  }

  const ranges: string[] = [];
  let rangeStart = 0;
  while (rangeStart < openDays.length) {
    let rangeEnd = rangeStart;
    while (
      rangeEnd + 1 < openDays.length &&
      DAY_LABELS.findIndex((d) => d.key === openDays[rangeEnd + 1]!.key) ===
        DAY_LABELS.findIndex((d) => d.key === openDays[rangeEnd]!.key) + 1
    ) {
      rangeEnd += 1;
    }
    const startLabel = openDays[rangeStart]!.label;
    const endLabel = openDays[rangeEnd]!.label;
    ranges.push(
      rangeStart === rangeEnd ? startLabel : `${startLabel}–${endLabel}`,
    );
    rangeStart = rangeEnd + 1;
  }

  const timeKeys = new Set(
    openDays.map(({ key }) => `${hours[key].open}|${hours[key].close}`),
  );
  const daySpan = ranges.join(", ");
  if (timeKeys.size === 1) {
    const sample = hours[openDays[0]!.key];
    return `${daySpan} · ${formatClock12(sample.open)} – ${formatClock12(sample.close)}`;
  }
  return `${daySpan} · Hours vary`;
}

export function validateHours(
  hours: Record<DayKey, DayHoursRow>,
): string | null {
  for (const { key, label } of DAY_LABELS) {
    const day = hours[key];
    if (day.closed) {
      continue;
    }
    if (!day.open || !day.close) {
      return `${label} needs open and close times.`;
    }
    if (day.open >= day.close) {
      return `${label}: close must be after open.`;
    }
  }
  const openDays = DAY_LABELS.filter(({ key }) => !hours[key].closed);
  if (openDays.length === 0) {
    return "Keep at least one day open.";
  }
  return null;
}
