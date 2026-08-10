"use client";

import { useEffect, useRef } from "react";

import type { BookingTone, DayBookingMeta } from "@/lib/bookings-api";
import { dateKeyFromLocalDate } from "@/lib/bookings-api";

export type WeekDay = {
  key: string;
  label: string;
  dayNum: number;
  date: Date;
  selected: boolean;
  today: boolean;
  tones: BookingTone[];
};

type WeekStripProps = {
  days: WeekDay[];
  onSelect: (date: Date) => void;
};

export function WeekStrip({ days, onSelect }: WeekStripProps) {
  const selectedRef = useRef<HTMLButtonElement>(null);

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
  }, [days]);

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
            className={
              day.selected
                ? "sp-week-day is-selected"
                : day.today
                  ? "sp-week-day is-today"
                  : "sp-week-day"
            }
            onClick={() => onSelect(day.date)}
          >
            <span className="sp-week-label">{day.label}</span>
            <span className="sp-week-num">{day.dayNum}</span>
            <span className="sp-week-dots" aria-hidden>
              {day.tones.length > 0
                ? day.tones.map((tone, index) => (
                    <i
                      key={`${tone}-${index}`}
                      className={`sp-week-dot is-${tone}`}
                    />
                  ))
                : null}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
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
    const meta = metaByDateKey[key];
    return {
      key,
      label: date.toLocaleDateString("en-US", { weekday: "short" }),
      dayNum,
      date,
      selected: key === selectedKey,
      today: key === todayKey,
      tones: meta?.tones.slice(0, 3) ?? [],
    };
  });
}
