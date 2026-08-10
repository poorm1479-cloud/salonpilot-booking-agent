"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

import type { BookingTone } from "@/components/dashboard/mock/demo-data";

export type DayBookingMeta = {
  count: number;
  tones: BookingTone[];
};

type MonthCalendarProps = {
  month: Date;
  selected: Date;
  dayMeta?: Record<number, DayBookingMeta>;
  onSelect: (date: Date) => void;
  onMonthChange: (month: Date) => void;
};

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

function dotsForMeta(meta: DayBookingMeta | undefined): BookingTone[] {
  if (!meta || meta.count <= 0) {
    return [];
  }
  if (meta.count <= 2) {
    return ["green"];
  }
  // 3+: show green + orange (legend). Prefer real tones when available.
  if (meta.tones.length >= 2) {
    return meta.tones.slice(0, 3);
  }
  return ["green", "orange"];
}

export function MonthCalendar({
  month,
  selected,
  dayMeta,
  onSelect,
  onMonthChange,
}: MonthCalendarProps) {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const first = new Date(year, monthIndex, 1);
  const startPad = first.getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const selectedKey = selected.toDateString();
  const todayKey = new Date().toDateString();

  const cells: Array<number | null> = [
    ...Array.from({ length: startPad }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  function shiftMonth(delta: number) {
    onMonthChange(new Date(year, monthIndex + delta, 1));
  }

  return (
    <div className="sp-month-cal" role="dialog" aria-label="Month calendar">
      <div className="sp-month-cal-nav">
        <button
          type="button"
          className="sp-month-cal-nav-btn"
          aria-label="Previous month"
          onClick={() => shiftMonth(-1)}
        >
          <ChevronLeft size={18} strokeWidth={2} aria-hidden />
        </button>
        <p className="sp-month-cal-title">
          {month.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
        </p>
        <button
          type="button"
          className="sp-month-cal-nav-btn"
          aria-label="Next month"
          onClick={() => shiftMonth(1)}
        >
          <ChevronRight size={18} strokeWidth={2} aria-hidden />
        </button>
      </div>

      <div className="sp-month-cal-weekdays">
        {WEEKDAYS.map((d, index) => (
          <span key={`${d}-${index}`}>{d}</span>
        ))}
      </div>

      <div className="sp-month-cal-grid">
        {cells.map((day, index) => {
          if (day === null) {
            return <span key={`e-${index}`} className="sp-month-cal-empty" />;
          }
          const date = new Date(year, monthIndex, day);
          const key = date.toDateString();
          const selectedDay = key === selectedKey;
          const isToday = key === todayKey;
          const dots = dotsForMeta(dayMeta?.[day]);
          return (
            <button
              key={key}
              type="button"
              className={
                selectedDay
                  ? "sp-month-cal-day is-selected"
                  : isToday
                    ? "sp-month-cal-day is-today"
                    : "sp-month-cal-day"
              }
              onClick={() => onSelect(date)}
            >
              <span className="sp-month-cal-num">{day}</span>
              {dots.length > 0 ? (
                <span className="sp-month-cal-dots" aria-hidden>
                  {dots.map((tone, dotIndex) => (
                    <i
                      key={`${tone}-${dotIndex}`}
                      className={`sp-month-cal-dot is-${tone}`}
                    />
                  ))}
                </span>
              ) : (
                <span className="sp-month-cal-dots is-empty" aria-hidden />
              )}
            </button>
          );
        })}
      </div>

      <div className="sp-month-cal-legend" aria-label="Booking legend">
        <span className="sp-month-cal-legend-item">
          <i className="sp-month-cal-dot is-green" />
          1–2 bookings
        </span>
        <span className="sp-month-cal-legend-item">
          <i className="sp-month-cal-dot is-green" />
          <i className="sp-month-cal-dot is-orange" />
          3+ bookings
        </span>
      </div>
    </div>
  );
}
