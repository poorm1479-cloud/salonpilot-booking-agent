"use client";

import { CheckCircle2, CircleAlert } from "lucide-react";
import type { FormEvent } from "react";

import {
  DAY_LABELS,
  type DayHoursRow,
  type DayKey,
} from "@/lib/onboarding-hours";

type BusinessHoursEditorProps = {
  hours: Record<DayKey, DayHoursRow>;
  busy: boolean;
  error: string | null;
  sourceHint?: string | null;
  hoursAutofilled?: boolean | null;
  onChange: (hours: Record<DayKey, DayHoursRow>) => void;
  onSubmit: () => void;
  onBack: () => void;
  /** `fields` omits form chrome so a parent can wrap the editor. */
  layout?: "standalone" | "fields";
  title?: string;
  caption?: string | null;
  submitLabel?: string;
  backLabel?: string;
};

function openTimePicker(input: HTMLInputElement) {
  try {
    if (typeof input.showPicker === "function") {
      input.showPicker();
    }
  } catch {
    // showPicker can throw if not triggered by a user gesture in some browsers.
  }
}

export function BusinessHoursEditor({
  hours,
  busy,
  error,
  sourceHint,
  hoursAutofilled = null,
  onChange,
  onSubmit,
  onBack,
  layout = "standalone",
  title = "Business hours",
  caption = "Step 2 of 3",
  submitLabel = "Next — Services",
  backLabel = "Back",
}: BusinessHoursEditorProps) {
  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }

  function updateDay(key: DayKey, patch: Partial<DayHoursRow>) {
    onChange({
      ...hours,
      [key]: { ...hours[key], ...patch },
    });
  }

  const bannerText =
    sourceHint ||
    (hoursAutofilled
      ? "Auto-filled from Google. Toggle to adjust."
      : hoursAutofilled === false
        ? "We couldn’t find hours online. Set them manually."
        : null);

  const fields = (
    <>
      {error ? <p className="auth-error">{error}</p> : null}

      <div className="onboarding-hours-list">
        {DAY_LABELS.map(({ key, label }) => {
          const day = hours[key];
          const open = !day.closed;
          return (
            <div key={key} className="onboarding-hours-row">
              <div className="onboarding-hours-day">{label}</div>

              {open ? (
                <div className="onboarding-hours-times">
                  <input
                    className="auth-input onboarding-hours-time"
                    type="time"
                    disabled={busy}
                    value={day.open}
                    onChange={(event) =>
                      updateDay(key, { open: event.target.value })
                    }
                    onClick={(event) => openTimePicker(event.currentTarget)}
                    onFocus={(event) => openTimePicker(event.currentTarget)}
                  />
                  <span className="onboarding-hours-sep">—</span>
                  <input
                    className="auth-input onboarding-hours-time"
                    type="time"
                    disabled={busy}
                    value={day.close}
                    onChange={(event) =>
                      updateDay(key, { close: event.target.value })
                    }
                    onClick={(event) => openTimePicker(event.currentTarget)}
                    onFocus={(event) => openTimePicker(event.currentTarget)}
                  />
                </div>
              ) : (
                <div className="onboarding-hours-closed-label">Closed</div>
              )}

              <button
                type="button"
                className={
                  open ? "onboarding-switch is-on" : "onboarding-switch"
                }
                role="switch"
                aria-checked={open}
                aria-label={
                  open
                    ? `${label} open. Tap to mark closed.`
                    : `${label} closed. Tap to set hours.`
                }
                disabled={busy}
                onClick={() => updateDay(key, { closed: !day.closed })}
              >
                <span className="onboarding-switch-knob" aria-hidden />
              </button>
            </div>
          );
        })}
      </div>

      {bannerText ? (
        <div
          className={
            hoursAutofilled
              ? "onboarding-autofill-banner"
              : "onboarding-autofill-banner is-warn"
          }
        >
          {hoursAutofilled ? (
            <CheckCircle2
              className="onboarding-autofill-banner-icon"
              size={18}
              strokeWidth={2}
              aria-hidden
            />
          ) : (
            <CircleAlert
              className="onboarding-autofill-banner-icon"
              size={18}
              strokeWidth={2}
              aria-hidden
            />
          )}
          <span>{bannerText}</span>
        </div>
      ) : null}
    </>
  );

  if (layout === "fields") {
    return <div className="onboarding-hours-fields">{fields}</div>;
  }

  return (
    <form className="auth-form auth-form-sticky" onSubmit={handleSubmit}>
      <div className="onboarding-form-scroll">
        <header className="auth-form-header">
          <h2 className="auth-title">{title}</h2>
          {caption ? <p className="onboarding-step-caption">{caption}</p> : null}
        </header>
        {fields}
      </div>

      <div className="auth-form-actions onboarding-sticky-actions onboarding-actions-row">
        <button
          type="button"
          className="auth-btn auth-btn-ghost"
          disabled={busy}
          onClick={onBack}
        >
          {backLabel}
        </button>
        <button
          type="submit"
          className="auth-btn auth-btn-primary"
          disabled={busy}
        >
          {busy ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
