"use client";

import type { CalendarBooking } from "@/lib/supabase/bookings";
import { formatTimeRange24 } from "@/lib/supabase/bookings";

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
  const showTime = height > 32;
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
      <span className="sp-timeline-booking-name">
        {booking.clientName} · {booking.serviceName}
      </span>
      {showTime ? (
        <span className="sp-timeline-booking-time">
          {formatTimeRange24(booking.startMin, booking.endMin)}
        </span>
      ) : null}
    </button>
  );
}
