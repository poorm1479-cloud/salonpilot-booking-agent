"use client";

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
  return (
    <div className="sp-view-toggle" role="tablist" aria-label="Calendar view">
      {OPTIONS.map((option) => (
        <button
          key={option.id}
          type="button"
          role="tab"
          aria-selected={value === option.id}
          className={
            value === option.id ? "sp-view-btn is-active" : "sp-view-btn"
          }
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
