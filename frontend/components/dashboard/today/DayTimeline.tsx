"use client";

import type { ReactNode } from "react";

import type { TimelineItem } from "@/components/dashboard/mock/demo-data";
import type { DemoBooking } from "@/components/dashboard/mock/demo-data";
import { TimelineBookingBlock } from "@/components/dashboard/today/TimelineBookingBlock";
import { TimelineGapBlock } from "@/components/dashboard/today/TimelineGapBlock";

type DayTimelineProps = {
  items: TimelineItem[];
  nowMin?: number | null;
  onBookingClick?: (booking: DemoBooking) => void;
  onGapClick?: (startMin: number) => void;
};

function NowMarker() {
  return (
    <div className="sp-now-line" aria-hidden>
      <i className="sp-now-dot" />
      <span className="sp-now-rule" />
    </div>
  );
}

export function DayTimeline({
  items,
  nowMin = null,
  onBookingClick,
  onGapClick,
}: DayTimelineProps) {
  const nodes: ReactNode[] = [];

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    const prev = i === 0 ? null : items[i - 1]!;
    const prevEnd =
      prev === null
        ? null
        : prev.kind === "booking"
          ? prev.booking.endMin
          : prev.endMin;
    const nextStart =
      item.kind === "booking" ? item.booking.startMin : item.startMin;

    if (
      nowMin !== null &&
      prevEnd !== null &&
      nowMin >= prevEnd &&
      nowMin <= nextStart
    ) {
      nodes.push(<NowMarker key={`now-before-${i}`} />);
    }

    if (item.kind === "booking") {
      const booking = item.booking;
      if (
        nowMin !== null &&
        nowMin > booking.startMin &&
        nowMin < booking.endMin
      ) {
        nodes.push(<NowMarker key={`now-in-${booking.id}`} />);
      }
      nodes.push(
        <TimelineBookingBlock
          key={booking.id}
          booking={booking}
          onClick={onBookingClick}
        />,
      );
    } else {
      if (
        nowMin !== null &&
        nowMin > item.startMin &&
        nowMin < item.endMin
      ) {
        nodes.push(<NowMarker key={`now-gap-${item.startMin}`} />);
      }
      nodes.push(
        <TimelineGapBlock
          key={`gap-${item.startMin}`}
          startMin={item.startMin}
          endMin={item.endMin}
          onBook={onGapClick}
        />,
      );
    }
  }

  return (
    <div className="sp-timeline" aria-label="Day schedule">
      {nodes}
    </div>
  );
}
