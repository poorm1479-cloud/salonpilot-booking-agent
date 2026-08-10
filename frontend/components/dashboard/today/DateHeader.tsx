"use client";

import { ColorModeToggle } from "@/components/dashboard/shell/ColorModeToggle";
import { CalendarMonthNav } from "@/components/dashboard/today/CalendarMonthNav";

type DateHeaderProps = {
  isToday: boolean;
  onJumpToday: () => void;
  monthLabel: string;
  onPrevMonth: () => void;
  onNextMonth: () => void;
};

export function DateHeader({
  isToday,
  onJumpToday,
  monthLabel,
  onPrevMonth,
  onNextMonth,
}: DateHeaderProps) {
  return (
    <header className="sp-today-header">
      <div className="sp-today-header-lead">
        <h1 className="sp-today-title">Calendar</h1>
        <CalendarMonthNav
          label={monthLabel}
          onPrev={onPrevMonth}
          onNext={onNextMonth}
        />
      </div>
      <div className="sp-today-header-actions">
        <ColorModeToggle />
        <button
          type="button"
          className={isToday ? "sp-today-jump is-current" : "sp-today-jump"}
          disabled={isToday}
          onClick={onJumpToday}
        >
          Today
        </button>
      </div>
    </header>
  );
}
