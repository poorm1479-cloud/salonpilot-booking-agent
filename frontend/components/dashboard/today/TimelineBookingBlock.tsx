"use client";

import type { CalendarBooking } from "@/lib/bookings-api";
import { formatClock, formatTimeRange } from "@/lib/bookings-api";

type TimelineBookingBlockProps = {
  booking: CalendarBooking;
  top: number;
  height: number;
  onClick?: (booking: CalendarBooking) => void;
};

export function TimelineBookingBlock({
  booking,
  top,
  height,
  onClick,
}: TimelineBookingBlockProps) {
  const showService = height > 44;
  const showTime = height > 60;
  const held = booking.status === "held";

  return (
    <button
      type="button"
      className={`sp-timeline-booking is-${booking.tone}${held ? " is-held" : ""}`}
      style={{ top, height }}
      onClick={(event) => {
        event.stopPropagation();
        onClick?.(booking);
      }}
    >
      <span className="sp-timeline-booking-name">{booking.clientName}</span>
      {showService ? (
        <span className="sp-timeline-booking-service">
          {booking.serviceName}
        </span>
      ) : null}
      {showTime ? (
        <span className="sp-timeline-booking-time">
          {formatTimeRange(booking.startMin, booking.endMin)}
        </span>
      ) : height > 36 ? (
        <span className="sp-timeline-booking-time">
          {formatClock(booking.startMin)}
        </span>
      ) : null}
    </button>
  );
}
