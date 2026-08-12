"use client";

import {
  CLIENT_STATUS_OPTIONS,
  type ClientTag,
} from "@/lib/supabase/clients";

type ClientStatusPickerProps = {
  value: ClientTag | null;
  onChange: (tag: ClientTag | null) => void;
  disabled?: boolean;
  className?: string;
  label?: string;
};

export function ClientStatusPicker({
  value,
  onChange,
  disabled = false,
  className = "sp-tag-select",
  label = "Status",
}: ClientStatusPickerProps) {
  return (
    <div className="sp-field">
      <span>{label}</span>
      <div
        className={className}
        role="radiogroup"
        aria-label={label}
      >
        <button
          type="button"
          role="radio"
          aria-checked={value === null}
          className={
            value === null ? "sp-tag-option is-selected" : "sp-tag-option"
          }
          disabled={disabled}
          onClick={() => onChange(null)}
        >
          None
        </button>
        {CLIENT_STATUS_OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={value === option.id}
            className={
              value === option.id ? "sp-tag-option is-selected" : "sp-tag-option"
            }
            disabled={disabled}
            onClick={() => onChange(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
