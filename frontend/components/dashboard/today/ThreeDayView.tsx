"use client";

import { useRef, type MouseEvent, type TouchEvent } from "react";

import type { CalendarBooking } from "@/lib/bookings-api";
import {
  dateKeyFromLocalDate,
  formatClock,
  hourLabel,
} from "@/lib/bookings-api";

/** ~70px per hour — denser than the day timeline. */
export const THREE_PX_PER_MIN = 70 / 60;
const MIN_BLOCK_PX = 22;

type ThreeDayViewProps = {
  startDate: Date;
  bookingsByDateKey: Record<string, CalendarBooking[]>;
  dayStartMin: number;
  dayEndMin: number;
  todayKey: string;
  nowMin?: number | null;
  onBookingClick?: (booking: CalendarBooking) => void;
  onSlotClick?: (dateKey: string, startMin: number) => void;
  onSwipePrev?: () => void;
  onSwipeNext?: () => void;
};

function startOfLocalDay(date: Date) {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

export function ThreeDayView({
  startDate,
  bookingsByDateKey,
  dayStartMin,
  dayEndMin,
  todayKey,
  nowMin = null,
  onBookingClick,
  onSlotClick,
  onSwipePrev,
  onSwipeNext,
}: ThreeDayViewProps) {
  const touchX = useRef<number | null>(null);
  const span = Math.max(dayEndMin - dayStartMin, 60);
  const height = span * THREE_PX_PER_MIN;

  const days = [0, 1, 2].map((offset) => {
    const date = startOfLocalDay(startDate);
    date.setDate(date.getDate() + offset);
    const dateKey = dateKeyFromLocalDate(date);
    return {
      date,
      dateKey,
      isToday: dateKey === todayKey,
      bookings: bookingsByDateKey[dateKey] ?? [],
    };
  });

  const hours: number[] = [];
  for (let min = dayStartMin; min < dayEndMin; min += 60) {
    hours.push(min);
  }

  function minutesFromY(clientY: number, el: HTMLElement): number | null {
    const rect = el.getBoundingClientRect();
    const y = clientY - rect.top;
    const raw = dayStartMin + y / THREE_PX_PER_MIN;
    const snapped = Math.round(raw / 5) * 5;
    return Math.min(Math.max(snapped, dayStartMin), dayEndMin - 5);
  }

  function handleColumnClick(
    event: MouseEvent<HTMLDivElement>,
    dateKey: string,
  ) {
    if (!onSlotClick) {
      return;
    }
    if ((event.target as HTMLElement).closest(".sp-three-appt")) {
      return;
    }
    const minutes = minutesFromY(event.clientY, event.currentTarget);
    if (minutes !== null) {
      onSlotClick(dateKey, minutes);
    }
  }

  function handleTouchStart(event: TouchEvent<HTMLDivElement>) {
    touchX.current = event.touches[0]?.clientX ?? null;
  }

  function handleTouchEnd(event: TouchEvent<HTMLDivElement>) {
    const startX = touchX.current;
    touchX.current = null;
    if (startX === null) {
      return;
    }
    const endX = event.changedTouches[0]?.clientX;
    if (endX === undefined) {
      return;
    }
    const diff = startX - endX;
    if (Math.abs(diff) < 60) {
      return;
    }
    if (diff > 0) {
      onSwipeNext?.();
    } else {
      onSwipePrev?.();
    }
  }

  const showNow =
    nowMin !== null && nowMin >= dayStartMin && nowMin <= dayEndMin;

  return (
    <div
      className="sp-three-day"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div className="sp-three-header-row">
        <div className="sp-three-header-spacer" aria-hidden />
        {days.map((day) => (
          <div
            key={day.dateKey}
            className={
              day.isToday
                ? "sp-three-day-header is-today"
                : "sp-three-day-header"
            }
          >
            <span>
              {day.date.toLocaleDateString("en-US", { weekday: "short" })}
            </span>
            <span className="sp-three-day-num">{day.date.getDate()}</span>
          </div>
        ))}
      </div>

      <div className="sp-three-body-row">
        <div className="sp-three-time-labels" aria-hidden>
          {hours.map((min) => (
            <div
              key={min}
              className="sp-three-time-label"
              style={{ height: 60 * THREE_PX_PER_MIN }}
            >
              {hourLabel(min)}
            </div>
          ))}
        </div>

        {days.map((day) => (
          <div
            key={day.dateKey}
            className="sp-three-day-col"
            style={{ height }}
            onClick={(event) => handleColumnClick(event, day.dateKey)}
          >
            {hours.map((min) => (
              <div
                key={min}
                className="sp-three-grid-line"
                style={{ top: (min - dayStartMin) * THREE_PX_PER_MIN }}
              />
            ))}

            {day.isToday && showNow ? (
              <div
                className="sp-three-now-line"
                style={{ top: (nowMin! - dayStartMin) * THREE_PX_PER_MIN }}
                aria-hidden
              >
                <i className="sp-three-now-dot" />
              </div>
            ) : null}

            {day.bookings.map((booking) => {
              const top = (booking.startMin - dayStartMin) * THREE_PX_PER_MIN;
              const natural =
                (booking.endMin - booking.startMin) * THREE_PX_PER_MIN;
              const blockHeight = Math.max(natural - 3, MIN_BLOCK_PX);
              const held = booking.status === "held";
              return (
                <button
                  key={booking.id}
                  type="button"
                  className={`sp-three-appt is-${booking.tone}${held ? " is-held" : ""}`}
                  style={{ top, height: blockHeight }}
                  onClick={(event) => {
                    event.stopPropagation();
                    onBookingClick?.(booking);
                  }}
                >
                  <span className="sp-three-appt-name">
                    {booking.clientName.split(" ")[0]}
                  </span>
                  {blockHeight > 40 ? (
                    <span className="sp-three-appt-service">
                      {booking.serviceName}
                    </span>
                  ) : null}
                  {blockHeight > 60 ? (
                    <span className="sp-three-appt-time">
                      {formatClock(booking.startMin)}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
