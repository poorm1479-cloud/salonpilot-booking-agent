"use client";

import { ColorModeToggle } from "@/components/dashboard/shell/ColorModeToggle";

type DateHeaderProps = {
  isToday: boolean;
  onJumpToday: () => void;
};

export function DateHeader({ isToday, onJumpToday }: DateHeaderProps) {
  return (
    <header className="sp-today-header">
      <h1 className="sp-today-title">Calendar</h1>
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
