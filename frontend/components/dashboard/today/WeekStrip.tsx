"use client";

import { useEffect, useRef } from "react";

import type { DayBookingMeta } from "@/lib/supabase/bookings";
import { dateKeyFromLocalDate } from "@/lib/supabase/bookings";

export type WeekDay = {
  key: string;
  label: string;
  dayNum: number;
  date: Date;
  selected: boolean;
  today: boolean;
  weekend: boolean;
};

type WeekStripProps = {
  days: WeekDay[];
  onSelect: (date: Date) => void;
};

export function WeekStrip({ days, onSelect }: WeekStripProps) {
  const selectedRef = useRef<HTMLButtonElement>(null);
  const selectedKey = days.find((day) => day.selected)?.key ?? null;

  useEffect(() => {
    const selected = selectedRef.current;
    if (!selected) {
      return;
    }
    selected.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [selectedKey]);

  return (
    <div className="sp-week-strip-wrap">
      <div className="sp-week-strip" role="tablist" aria-label="Dates">
        {days.map((day) => (
          <button
            key={day.key}
            ref={day.selected ? selectedRef : undefined}
            type="button"
            role="tab"
            aria-selected={day.selected}
            className={[
              "sp-week-day",
              day.selected ? "is-selected" : "",
              day.today ? "is-today" : "",
              day.weekend ? "is-weekend" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            onClick={() => onSelect(day.date)}
          >
            <span className="sp-week-label">{day.label}</span>
            <span className="sp-week-num">{day.dayNum}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function startOfDay(date: Date) {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function addDays(date: Date, days: number) {
  const next = startOfDay(date);
  next.setDate(next.getDate() + days);
  return next;
}

/** Mon–Sun row for the week containing the selected date. */
export function buildWeekStrip(
  selected: Date,
  todayKey: string,
  _metaByDateKey: Record<string, DayBookingMeta> = {},
): WeekDay[] {
  const anchor = startOfDay(selected);
  const dayOfWeek = anchor.getDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = addDays(anchor, mondayOffset);
  const selectedKey = dateKeyFromLocalDate(selected);

  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(monday, index);
    const key = dateKeyFromLocalDate(date);
    const weekday = date.getDay();
    return {
      key,
      label: date.toLocaleDateString("en-US", { weekday: "short" }),
      dayNum: date.getDate(),
      date,
      selected: key === selectedKey,
      today: key === todayKey,
      weekend: weekday === 0 || weekday === 6,
    };
  });
}

/** Horizontal strip for every day in the selected month. */
export function buildMonthStrip(
  selected: Date,
  todayKey: string,
  metaByDateKey: Record<string, DayBookingMeta> = {},
): WeekDay[] {
  const year = selected.getFullYear();
  const month = selected.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const selectedKey = dateKeyFromLocalDate(selected);

  return Array.from({ length: daysInMonth }, (_, i) => {
    const dayNum = i + 1;
    const date = new Date(year, month, dayNum);
    const key = dateKeyFromLocalDate(date);
    const weekday = date.getDay();
    return {
      key,
      label: date.toLocaleDateString("en-US", { weekday: "short" }),
      dayNum,
      date,
      selected: key === selectedKey,
      today: key === todayKey,
      weekend: weekday === 0 || weekday === 6,
    };
  });
}
