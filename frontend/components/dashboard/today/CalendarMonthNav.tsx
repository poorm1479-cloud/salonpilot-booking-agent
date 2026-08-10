"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

type CalendarMonthNavProps = {
  label: string;
  onPrev: () => void;
  onNext: () => void;
};

export function CalendarMonthNav({
  label,
  onPrev,
  onNext,
}: CalendarMonthNavProps) {
  return (
    <div className="sp-cal-month-nav">
      <button
        type="button"
        className="sp-cal-month-nav-btn"
        aria-label="Previous"
        onClick={onPrev}
      >
        <ChevronLeft size={20} strokeWidth={2} aria-hidden />
      </button>
      <p className="sp-cal-month-label">{label}</p>
      <button
        type="button"
        className="sp-cal-month-nav-btn"
        aria-label="Next"
        onClick={onNext}
      >
        <ChevronRight size={20} strokeWidth={2} aria-hidden />
      </button>
    </div>
  );
}
