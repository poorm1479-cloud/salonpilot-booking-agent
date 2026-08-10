"use client";

import type { DemoBooking } from "@/components/dashboard/mock/demo-data";
import {
  formatTimeRange,
  hourLabel,
} from "@/components/dashboard/mock/demo-data";

type TimelineBookingBlockProps = {
  booking: DemoBooking;
  onClick?: (booking: DemoBooking) => void;
};

export function TimelineBookingBlock({
  booking,
  onClick,
}: TimelineBookingBlockProps) {
  return (
    <button
      type="button"
      className="sp-timeline-booking"
      onClick={() => onClick?.(booking)}
    >
      <span className="sp-timeline-hour" aria-hidden>
        {hourLabel(booking.startMin)}
      </span>
      <span className={`sp-timeline-card is-${booking.tone}`}>
        <span className="sp-timeline-card-top">
          <strong>{booking.clientName}</strong>
          <span className="sp-timeline-range">
            {formatTimeRange(booking.startMin, booking.endMin)}
          </span>
        </span>
        <span className="sp-timeline-service">{booking.serviceName}</span>
      </span>
    </button>
  );
}
