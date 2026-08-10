"use client";

import { useEffect, useRef } from "react";

type WeekDay = {
  key: string;
  label: string;
  dayNum: number;
  date: Date;
  selected: boolean;
  today: boolean;
};

type WeekStripProps = {
  days: WeekDay[];
  onSelect: (date: Date) => void;
};

export function WeekStrip({ days, onSelect }: WeekStripProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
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
      <div
        ref={scrollerRef}
        className="sp-week-strip"
        role="tablist"
        aria-label="Dates"
      >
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
          </button>
        ))}
      </div>
    </div>
  );
}

/** Horizontal strip: selected day centered in a scrollable ±span window. */
export function buildWeekStrip(center: Date, span = 21): WeekDay[] {
  const mid = new Date(center);
  mid.setHours(0, 0, 0, 0);
  const start = new Date(mid);
  start.setDate(mid.getDate() - Math.floor(span / 2));

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const centerKey = mid.toDateString();

  return Array.from({ length: span }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return {
      key: d.toISOString(),
      label: d.toLocaleDateString("en-US", { weekday: "short" }),
      dayNum: d.getDate(),
      date: d,
      selected: d.toDateString() === centerKey,
      today: d.getTime() === today.getTime(),
    };
  });
}
