"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

export type CalendarViewMode = "day" | "3day" | "month";

type ViewToggleProps = {
  value: CalendarViewMode;
  onChange: (view: CalendarViewMode) => void;
};

const OPTIONS: Array<{ id: CalendarViewMode; label: string }> = [
  { id: "day", label: "Day" },
  { id: "3day", label: "3 Days" },
  { id: "month", label: "Month" },
];

export function ViewToggle({ value, onChange }: ViewToggleProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const active = OPTIONS.find((option) => option.id === value) ?? OPTIONS[0]!;

  useEffect(() => {
    if (!open) {
      return;
    }
    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [open]);

  return (
    <div className="sp-cal-view-menu" ref={rootRef}>
      <button
        type="button"
        className="sp-cal-view-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span>{active.label}</span>
        <ChevronDown size={16} strokeWidth={2.25} aria-hidden />
      </button>
      {open ? (
        <ul className="sp-cal-view-dropdown" role="listbox" aria-label="Calendar view">
          {OPTIONS.map((option) => (
            <li key={option.id}>
              <button
                type="button"
                role="option"
                aria-selected={value === option.id}
                className={
                  value === option.id
                    ? "sp-cal-view-option is-active"
                    : "sp-cal-view-option"
                }
                onClick={() => {
                  onChange(option.id);
                  setOpen(false);
                }}
              >
                {option.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
