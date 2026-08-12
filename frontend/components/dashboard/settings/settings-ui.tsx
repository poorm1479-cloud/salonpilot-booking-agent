"use client";

import type { LucideIcon } from "lucide-react";

export type IconTone = "accent" | "muted";

export type NavRow = {
  id: string;
  kind: "nav";
  label: string;
  subtitle?: string;
  icon: LucideIcon;
  tone: IconTone;
  value?: string;
  onClick?: () => void;
};

export type ToggleRow = {
  id: string;
  kind: "toggle";
  label: string;
  subtitle?: string;
  icon: LucideIcon;
  tone: IconTone;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
};

export type SettingsRow = NavRow | ToggleRow;

export function SettingsIcon({
  icon: Icon,
  tone,
}: {
  icon: LucideIcon;
  tone: IconTone;
}) {
  return (
    <span className={`sp-settings-icon is-${tone}`} aria-hidden>
      <Icon size={17} strokeWidth={1.85} />
    </span>
  );
}

export function SettingsRowView({ row }: { row: SettingsRow }) {
  const body = (
    <>
      <SettingsIcon icon={row.icon} tone={row.tone} />
      <span className="sp-settings-copy">
        <span className="sp-settings-label">{row.label}</span>
        {row.subtitle ? (
          <span className="sp-settings-sub">{row.subtitle}</span>
        ) : null}
      </span>
    </>
  );

  if (row.kind === "toggle") {
    return (
      <div className="sp-settings-row">
        {body}
        <button
          type="button"
          className={row.checked ? "sp-toggle is-on" : "sp-toggle"}
          role="switch"
          aria-checked={row.checked}
          aria-label={row.label}
          disabled={row.disabled}
          onClick={() => row.onChange(!row.checked)}
        >
          <span className="sp-toggle-knob" aria-hidden />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      className="sp-settings-row"
      onClick={row.onClick}
      disabled={!row.onClick}
    >
      {body}
      {row.value ? (
        <span className="sp-settings-value">{row.value}</span>
      ) : null}
      {row.onClick ? (
        <span className="sp-chevron" aria-hidden>
          ›
        </span>
      ) : null}
    </button>
  );
}

export function SettingsRowList({ rows }: { rows: SettingsRow[] }) {
  return (
    <ul className="sp-settings-list">
      {rows.map((row) => (
        <li key={row.id}>
          <SettingsRowView row={row} />
        </li>
      ))}
    </ul>
  );
}
