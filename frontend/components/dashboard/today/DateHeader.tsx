"use client";

import { ChevronDown } from "lucide-react";

import { ColorModeToggle } from "@/components/dashboard/shell/ColorModeToggle";

type DateHeaderProps = {
  date: Date;
  calendarOpen: boolean;
  isToday: boolean;
  onToggleCalendar: () => void;
  onJumpToday: () => void;
};

export function DateHeader({
  date,
  calendarOpen,
  isToday,
  onToggleCalendar,
  onJumpToday,
}: DateHeaderProps) {
  const weekday = date.toLocaleDateString("en-US", { weekday: "long" });
  const rest = date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  return (
    <header className="sp-today-header">
      <div className="sp-today-heading">
        <button
          type="button"
          className="sp-date-trigger"
          aria-expanded={calendarOpen}
          onClick={onToggleCalendar}
        >
          <span className="sp-date-weekday">{weekday}</span>
          <span className="sp-date-title">
            {rest}
            <ChevronDown
              size={18}
              strokeWidth={2.25}
              className={
                calendarOpen ? "sp-date-chevron is-open" : "sp-date-chevron"
              }
              aria-hidden
            />
          </span>
        </button>
        <button
          type="button"
          className={isToday ? "sp-today-jump is-current" : "sp-today-jump"}
          disabled={isToday}
          onClick={onJumpToday}
        >
          Today
        </button>
      </div>
      <ColorModeToggle />
    </header>
  );
}
