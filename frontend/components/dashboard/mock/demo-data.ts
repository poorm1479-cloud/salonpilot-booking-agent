/** Demo data for SalonPilot dashboard UI (design-doc mockups). */

export type ClientAvatarTone =
  | "purple"
  | "green"
  | "blue"
  | "orange"
  | "pink"
  | "teal";

export type DemoClient = {
  id: string;
  name: string;
  phone: string;
  memo: string;
  initials: string;
  visits: number;
  noShows: number;
  /** e.g. Balayage */
  lastService: string;
  /** e.g. Aug 5 — shown next to last service */
  lastVisitDate: string;
  /** ISO date for sorting Recent */
  lastVisitIso: string;
  clientSince: string;
  avatarTone: ClientAvatarTone;
};

export type BookingTone = "green" | "blue" | "orange" | "purple";

export type DemoClientVisit = {
  id: string;
  clientId: string;
  serviceName: string;
  /** e.g. Aug 1, 2026 · 11:00 AM */
  whenLabel: string;
  /** e.g. 1h */
  durationLabel: string;
  tone: BookingTone;
};

export type DemoBooking = {
  id: string;
  clientId: string;
  clientName: string;
  serviceName: string;
  startMin: number; // minutes from midnight
  endMin: number;
  tone: BookingTone;
};

export type TimelineItem =
  | { kind: "booking"; booking: DemoBooking }
  | { kind: "gap"; startMin: number; endMin: number };

export const DEMO_CLIENTS: DemoClient[] = [
  {
    id: "c1",
    name: "Ashley Kim",
    phone: "+1 (415) 555-0103",
    memo: "Balayage every 10–12 weeks",
    initials: "AK",
    visits: 12,
    noShows: 0,
    lastService: "Balayage",
    lastVisitDate: "Aug 5",
    lastVisitIso: "2026-08-05",
    clientSince: "Jan 2023",
    avatarTone: "purple",
  },
  {
    id: "c2",
    name: "Jane Smith",
    phone: "+1 (415) 555-0101",
    memo: "Prefers low heat · allergic to ammonia",
    initials: "JS",
    visits: 8,
    noShows: 0,
    lastService: "Haircut & Color",
    lastVisitDate: "Aug 8",
    lastVisitIso: "2026-08-08",
    clientSince: "Mar 2024",
    avatarTone: "green",
  },
  {
    id: "c3",
    name: "Maria Lopez",
    phone: "(555) 234-5678",
    memo: "Prefers low heat on blowout. Sensitive scalp — use gentle products. Always runs 5 min late.",
    initials: "ML",
    visits: 15,
    noShows: 0,
    lastService: "Blowout",
    lastVisitDate: "Aug 1",
    lastVisitIso: "2026-08-01",
    clientSince: "Jan '25",
    avatarTone: "blue",
  },
  {
    id: "c4",
    name: "Rachel Davis",
    phone: "+1 (415) 555-0104",
    memo: "",
    initials: "RD",
    visits: 6,
    noShows: 0,
    lastService: "Highlights",
    lastVisitDate: "Jul 25",
    lastVisitIso: "2026-07-25",
    clientSince: "Nov 2025",
    avatarTone: "orange",
  },
  {
    id: "c5",
    name: "Tina Wang",
    phone: "+1 (415) 555-0106",
    memo: "Prefers Saturday mornings",
    initials: "TW",
    visits: 4,
    noShows: 2,
    lastService: "Keratin",
    lastVisitDate: "Jul 18",
    lastVisitIso: "2026-07-18",
    clientSince: "Feb 2025",
    avatarTone: "pink",
  },
  {
    id: "c6",
    name: "Sarah Johnson",
    phone: "+1 (415) 555-0107",
    memo: "Regular trim every 6 weeks",
    initials: "SJ",
    visits: 22,
    noShows: 0,
    lastService: "Trim",
    lastVisitDate: "Jul 10",
    lastVisitIso: "2026-07-10",
    clientSince: "Sep 2022",
    avatarTone: "teal",
  },
  {
    id: "c7",
    name: "Lisa Park",
    phone: "+1 (415) 555-0108",
    memo: "",
    initials: "LP",
    visits: 3,
    noShows: 0,
    lastService: "Toner",
    lastVisitDate: "Jul 3",
    lastVisitIso: "2026-07-03",
    clientSince: "Apr 2026",
    avatarTone: "purple",
  },
  {
    id: "c8",
    name: "Olivia Wright",
    phone: "+1 (415) 555-0105",
    memo: "First-time color — patch test done",
    initials: "OW",
    visits: 1,
    noShows: 0,
    lastService: "Full Color",
    lastVisitDate: "Aug 3",
    lastVisitIso: "2026-08-03",
    clientSince: "Aug 2026",
    avatarTone: "green",
  },
  {
    id: "c9",
    name: "Emily Chen",
    phone: "+1 (415) 555-0109",
    memo: "Loves warm tones",
    initials: "EC",
    visits: 9,
    noShows: 0,
    lastService: "Gloss",
    lastVisitDate: "Jun 28",
    lastVisitIso: "2026-06-28",
    clientSince: "May 2024",
    avatarTone: "blue",
  },
  {
    id: "c10",
    name: "Nora Patel",
    phone: "+1 (415) 555-0110",
    memo: "",
    initials: "NP",
    visits: 5,
    noShows: 1,
    lastService: "Blowout",
    lastVisitDate: "Jun 20",
    lastVisitIso: "2026-06-20",
    clientSince: "Jan 2025",
    avatarTone: "orange",
  },
];

/** Recent visits shown on client detail. */
export const DEMO_CLIENT_VISITS: DemoClientVisit[] = [
  {
    id: "v-c3-1",
    clientId: "c3",
    serviceName: "Blowout",
    whenLabel: "Aug 1, 2026 · 11:00 AM",
    durationLabel: "1h",
    tone: "blue",
  },
  {
    id: "v-c3-2",
    clientId: "c3",
    serviceName: "Blowout",
    whenLabel: "Jul 4, 2026 · 2:00 PM",
    durationLabel: "1h",
    tone: "blue",
  },
  {
    id: "v-c3-3",
    clientId: "c3",
    serviceName: "Highlights",
    whenLabel: "Jun 5, 2026 · 10:00 AM",
    durationLabel: "2h",
    tone: "orange",
  },
  {
    id: "v-c1-1",
    clientId: "c1",
    serviceName: "Balayage",
    whenLabel: "Aug 5, 2026 · 1:00 PM",
    durationLabel: "1.5h",
    tone: "orange",
  },
  {
    id: "v-c1-2",
    clientId: "c1",
    serviceName: "Trim",
    whenLabel: "May 12, 2026 · 11:30 AM",
    durationLabel: "45m",
    tone: "green",
  },
  {
    id: "v-c1-3",
    clientId: "c1",
    serviceName: "Balayage",
    whenLabel: "Feb 20, 2026 · 2:00 PM",
    durationLabel: "1.5h",
    tone: "orange",
  },
  {
    id: "v-c2-1",
    clientId: "c2",
    serviceName: "Haircut & Color",
    whenLabel: "Aug 8, 2026 · 9:00 AM",
    durationLabel: "1h",
    tone: "green",
  },
  {
    id: "v-c2-2",
    clientId: "c2",
    serviceName: "Blowout",
    whenLabel: "Jul 11, 2026 · 3:00 PM",
    durationLabel: "45m",
    tone: "blue",
  },
  {
    id: "v-c2-3",
    clientId: "c2",
    serviceName: "Highlights",
    whenLabel: "May 30, 2026 · 10:00 AM",
    durationLabel: "2h",
    tone: "purple",
  },
  {
    id: "v-c4-1",
    clientId: "c4",
    serviceName: "Highlights",
    whenLabel: "Jul 25, 2026 · 3:00 PM",
    durationLabel: "1.5h",
    tone: "purple",
  },
  {
    id: "v-c4-2",
    clientId: "c4",
    serviceName: "Blowout",
    whenLabel: "Jun 14, 2026 · 11:00 AM",
    durationLabel: "45m",
    tone: "blue",
  },
  {
    id: "v-c5-1",
    clientId: "c5",
    serviceName: "Keratin",
    whenLabel: "Jul 18, 2026 · 10:00 AM",
    durationLabel: "2h",
    tone: "orange",
  },
  {
    id: "v-c5-2",
    clientId: "c5",
    serviceName: "Trim",
    whenLabel: "May 2, 2026 · 1:00 PM",
    durationLabel: "30m",
    tone: "green",
  },
  {
    id: "v-c6-1",
    clientId: "c6",
    serviceName: "Trim",
    whenLabel: "Jul 10, 2026 · 4:00 PM",
    durationLabel: "30m",
    tone: "green",
  },
  {
    id: "v-c6-2",
    clientId: "c6",
    serviceName: "Trim",
    whenLabel: "May 29, 2026 · 4:00 PM",
    durationLabel: "30m",
    tone: "green",
  },
  {
    id: "v-c6-3",
    clientId: "c6",
    serviceName: "Blowout",
    whenLabel: "Apr 10, 2026 · 12:00 PM",
    durationLabel: "45m",
    tone: "blue",
  },
];

export function getClientVisits(clientId: string): DemoClientVisit[] {
  return DEMO_CLIENT_VISITS.filter((visit) => visit.clientId === clientId);
}

/** Design doc home sample day (Aug 8). */
export const DEMO_BOOKINGS_TODAY: DemoBooking[] = [
  {
    id: "b1",
    clientId: "c2",
    clientName: "Jane Smith",
    serviceName: "Haircut & Color",
    startMin: 9 * 60,
    endMin: 10 * 60,
    tone: "green",
  },
  {
    id: "b2",
    clientId: "c3",
    clientName: "Maria Lopez",
    serviceName: "Blowout",
    startMin: 11 * 60,
    endMin: 11 * 60 + 30,
    tone: "blue",
  },
  {
    id: "b3",
    clientId: "c1",
    clientName: "Ashley Kim",
    serviceName: "Balayage",
    startMin: 13 * 60,
    endMin: 14 * 60 + 30,
    tone: "orange",
  },
  {
    id: "b4",
    clientId: "c4",
    clientName: "Rachel Davis",
    serviceName: "Highlights",
    startMin: 15 * 60,
    endMin: 16 * 60,
    tone: "purple",
  },
];

export const DEMO_BOOK_LINK = {
  slug: "luna",
  url: "https://book.salonpilot.com/luna",
  visits: 128,
  bookings: 19,
  conversionPct: 14.8,
};

/** Demo month markers: day-of-month → booking count + sample tones. */
export const DEMO_MONTH_DAY_META: Record<
  number,
  { count: number; tones: BookingTone[] }
> = {
  1: { count: 1, tones: ["green"] },
  3: { count: 2, tones: ["green", "blue"] },
  5: { count: 1, tones: ["blue"] },
  8: { count: 4, tones: ["green", "blue", "orange", "purple"] },
  9: { count: 2, tones: ["green", "orange"] },
  11: { count: 1, tones: ["purple"] },
  12: { count: 3, tones: ["green", "blue", "orange"] },
  14: { count: 2, tones: ["blue", "green"] },
  15: { count: 3, tones: ["green", "blue", "orange"] },
  18: { count: 1, tones: ["green"] },
  21: { count: 4, tones: ["green", "orange", "purple"] },
  22: { count: 2, tones: ["blue", "green"] },
  26: { count: 1, tones: ["orange"] },
  28: { count: 3, tones: ["green", "blue", "purple"] },
};

export function formatClock(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  if (m === 0) {
    return `${h12} ${ampm}`;
  }
  return `${h12}:${String(m).padStart(2, "0")} ${ampm}`;
}

/** Cleaner range like 9:00–10:00 */
export function formatTimeRange(startMin: number, endMin: number): string {
  function part(min: number): string {
    const h = Math.floor(min / 60);
    const m = min % 60;
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${String(m).padStart(2, "0")}`;
  }
  return `${part(startMin)}–${part(endMin)}`;
}

export function gapLabel(startMin: number, endMin: number): string {
  const mins = endMin - startMin;
  const hours = mins / 60;
  const open =
    hours === 1
      ? "1h open"
      : Number.isInteger(hours)
        ? `${hours}h open`
        : `${mins}m open`;
  return `+ Tap to book · ${open}`;
}

export function buildTimeline(
  bookings: DemoBooking[],
  dayStartMin = 9 * 60,
  dayEndMin = 17 * 60,
): TimelineItem[] {
  const sorted = [...bookings].sort((a, b) => a.startMin - b.startMin);
  const items: TimelineItem[] = [];
  let cursor = dayStartMin;

  for (const booking of sorted) {
    if (booking.startMin > cursor) {
      items.push({ kind: "gap", startMin: cursor, endMin: booking.startMin });
    }
    items.push({ kind: "booking", booking });
    cursor = Math.max(cursor, booking.endMin);
  }

  if (cursor < dayEndMin) {
    items.push({ kind: "gap", startMin: cursor, endMin: dayEndMin });
  }

  return items;
}

export function hourLabel(min: number): string {
  const h = Math.floor(min / 60);
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12} ${ampm}`;
}
