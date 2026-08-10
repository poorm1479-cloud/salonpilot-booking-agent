"use client";

import { useRef, type MouseEvent } from "react";

import type { CalendarBooking } from "@/lib/bookings-api";
import { formatClock, hourLabel } from "@/lib/bookings-api";
import { TimelineBookingBlock } from "@/components/dashboard/today/TimelineBookingBlock";

/** Pixels per minute — 80px per hour (matches calendar mock). */
export const PX_PER_MIN = 80 / 60;
const MIN_BLOCK_PX = 28;
const SNAP_MIN = 5;

type DayTimelineProps = {
  bookings: CalendarBooking[];
  dayStartMin: number;
  dayEndMin: number;
  nowMin?: number | null;
  onBookingClick?: (booking: CalendarBooking) => void;
  onSlotClick?: (startMin: number) => void;
};

export function DayTimeline({
  bookings,
  dayStartMin,
  dayEndMin,
  nowMin = null,
  onBookingClick,
  onSlotClick,
}: DayTimelineProps) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const span = Math.max(dayEndMin - dayStartMin, 60);
  const height = span * PX_PER_MIN;

  const hours: number[] = [];
  for (let min = dayStartMin; min < dayEndMin; min += 60) {
    hours.push(min);
  }

  function minutesFromEvent(event: MouseEvent<HTMLDivElement>): number | null {
    const el = canvasRef.current;
    if (!el) {
      return null;
    }
    const rect = el.getBoundingClientRect();
    const y = event.clientY - rect.top;
    const raw = dayStartMin + y / PX_PER_MIN;
    const snapped = Math.round(raw / SNAP_MIN) * SNAP_MIN;
    return Math.min(Math.max(snapped, dayStartMin), dayEndMin - SNAP_MIN);
  }

  function handleCanvasClick(event: MouseEvent<HTMLDivElement>) {
    if (!onSlotClick) {
      return;
    }
    if ((event.target as HTMLElement).closest(".sp-timeline-booking")) {
      return;
    }
    const minutes = minutesFromEvent(event);
    if (minutes !== null) {
      onSlotClick(minutes);
    }
  }

  const showNow =
    nowMin !== null && nowMin >= dayStartMin && nowMin <= dayEndMin;

  return (
    <div className="sp-timeline" aria-label="Day schedule">
      <div
        ref={canvasRef}
        className="sp-timeline-canvas"
        style={{ height }}
        onClick={handleCanvasClick}
      >
        <div className="sp-timeline-hours" aria-hidden>
          {hours.map((min) => {
            const top = (min - dayStartMin) * PX_PER_MIN;
            return (
              <div
                key={min}
                className="sp-timeline-hour-row"
                style={{ top, height: 60 * PX_PER_MIN }}
              >
                <span className="sp-timeline-hour">{hourLabel(min)}</span>
                <span className="sp-timeline-hour-line" />
              </div>
            );
          })}
        </div>

        <div className="sp-timeline-events">
          {bookings.map((booking) => {
            const top = (booking.startMin - dayStartMin) * PX_PER_MIN;
            const natural = (booking.endMin - booking.startMin) * PX_PER_MIN;
            const blockHeight = Math.max(natural - 4, MIN_BLOCK_PX);
            return (
              <TimelineBookingBlock
                key={booking.id}
                booking={booking}
                top={top}
                height={blockHeight}
                onClick={onBookingClick}
              />
            );
          })}
        </div>

        {showNow ? (
          <div
            className="sp-now-line"
            style={{ top: (nowMin! - dayStartMin) * PX_PER_MIN }}
            aria-hidden
          >
            <span className="sp-now-label">{formatClock(nowMin!)}</span>
            <i className="sp-now-dot" />
            <span className="sp-now-rule" />
          </div>
        ) : null}
      </div>
    </div>
  );
}
