"use client";

import { gapLabel, hourLabel } from "@/components/dashboard/mock/demo-data";

type TimelineGapBlockProps = {
  startMin: number;
  endMin: number;
  onBook?: (startMin: number) => void;
};

export function TimelineGapBlock({
  startMin,
  endMin,
  onBook,
}: TimelineGapBlockProps) {
  return (
    <button
      type="button"
      className="sp-timeline-gap"
      onClick={() => onBook?.(startMin)}
    >
      <span className="sp-timeline-hour" aria-hidden>
        {hourLabel(startMin)}
      </span>
      <span className="sp-timeline-gap-label">
        {gapLabel(startMin, endMin)}
      </span>
    </button>
  );
}
