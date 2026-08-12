"use client";

import type { CalendarBooking, DayBookingMeta } from "@/lib/supabase/bookings";
import {
  dateKeyFromLocalDate,
  formatClock,
} from "@/lib/supabase/bookings";

type MonthViewProps = {
  month: Date;
  selected: Date;
  todayKey: string;
  metaByDateKey: Record<string, DayBookingMeta>;
  dayBookings: CalendarBooking[];
  onSelect: (date: Date) => void;
  onBookingClick?: (booking: CalendarBooking) => void;
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function mondayStartIndex(year: number, month: number): number {
  const dow = new Date(year, month, 1).getDay();
  return dow === 0 ? 6 : dow - 1;
}

export function MonthView({
  month,
  selected,
  todayKey,
  metaByDateKey,
  dayBookings,
  onSelect,
  onBookingClick,
}: MonthViewProps) {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const startPad = mondayStartIndex(year, monthIndex);
  const selectedKey = dateKeyFromLocalDate(selected);
  const prevMonthLast = new Date(year, monthIndex, 0).getDate();

  type Cell =
    | { kind: "other"; day: number }
    | { kind: "current"; day: number; date: Date; dateKey: string };

  const cells: Cell[] = [];

  for (let i = startPad - 1; i >= 0; i -= 1) {
    cells.push({ kind: "other", day: prevMonthLast - i });
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(year, monthIndex, day);
    cells.push({
      kind: "current",
      day,
      date,
      dateKey: dateKeyFromLocalDate(date),
    });
  }

  const remaining = cells.length % 7 === 0 ? 0 : 7 - (cells.length % 7);
  for (let i = 1; i <= remaining; i += 1) {
    cells.push({ kind: "other", day: i });
  }

  const detailLabel = selected.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });

  return (
    <div className="sp-month-view">
      <div className="sp-month-grid-header">
        {WEEKDAYS.map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>

      <div className="sp-month-grid">
        {cells.map((cell, index) => {
          if (cell.kind === "other") {
            return (
              <div
                key={`o-${index}-${cell.day}`}
                className="sp-month-cell is-other"
                aria-hidden
              >
                <span className="sp-month-cell-num">{cell.day}</span>
              </div>
            );
          }

          const meta = metaByDateKey[cell.dateKey];
          const tones = meta?.tones.slice(0, 3) ?? [];
          const isToday = cell.dateKey === todayKey;
          const isSelected = cell.dateKey === selectedKey;
          const count = meta?.count ?? 0;

          return (
            <button
              key={cell.dateKey}
              type="button"
              className={[
                "sp-month-cell",
                isToday ? "is-today" : "",
                isSelected ? "is-selected" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              onClick={() => onSelect(cell.date)}
            >
              <span className="sp-month-cell-num">{cell.day}</span>
              {tones.length > 0 ? (
                <span className="sp-month-cell-dots" aria-hidden>
                  {tones.map((tone, dotIndex) => (
                    <i
                      key={`${tone}-${dotIndex}`}
                      className={`sp-month-cell-dot is-${tone}`}
                    />
                  ))}
                </span>
              ) : null}
              {count > 3 ? (
                <span className="sp-month-cell-count">{count}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="sp-month-day-detail">
        <p className="sp-month-day-detail-header">{detailLabel}</p>
        <div className="sp-month-day-detail-body">
          {dayBookings.length === 0 ? (
            <p className="sp-month-day-detail-empty">No appointments</p>
          ) : (
            <ul className="sp-month-day-detail-list">
              {dayBookings.map((booking) => {
                const duration = booking.endMin - booking.startMin;
                const held = booking.status === "held";
                return (
                  <li key={booking.id}>
                    <button
                      type="button"
                      className={`sp-month-day-detail-item${held ? " is-held" : ""}`}
                      onClick={() => onBookingClick?.(booking)}
                    >
                      <span
                        className={`sp-month-day-detail-bar is-${booking.tone}`}
                        aria-hidden
                      />
                      <span className="sp-month-day-detail-info">
                        <span className="sp-month-day-detail-name">
                          {booking.clientName}
                        </span>
                        <span className="sp-month-day-detail-service">
                          {booking.serviceName} · {duration} min
                        </span>
                      </span>
                      <span className="sp-month-day-detail-time">
                        {formatClock(booking.startMin)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
