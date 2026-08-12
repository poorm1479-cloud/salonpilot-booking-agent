"use client";

import type { ReactNode } from "react";

type DateHeaderProps = {
  monthLabel: string;
  viewToggle: ReactNode;
  onToday?: () => void;
  isToday?: boolean;
};

export function DateHeader({
  monthLabel,
  viewToggle,
  onToday,
  isToday = false,
}: DateHeaderProps) {
  return (
    <header className="sp-cal-header">
      <p className="sp-cal-month-label">{monthLabel}</p>
      <div className="sp-today-header-actions">
        {onToday ? (
          <button
            type="button"
            className={`sp-today-jump${isToday ? " is-current" : ""}`}
            disabled={isToday}
            aria-current={isToday ? "date" : undefined}
            onClick={onToday}
          >
            Today
          </button>
        ) : null}
        {viewToggle}
      </div>
    </header>
  );
}
