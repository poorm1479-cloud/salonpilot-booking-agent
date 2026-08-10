"use client";

import { CheckCircle2 } from "lucide-react";
import type { FormEvent } from "react";

export type StudioDraft = {
  name: string;
  location: string;
  phone: string;
};

type StudioFieldKey = keyof StudioDraft;

type StudioStepProps = {
  studio: StudioDraft;
  autofilled: Partial<Record<StudioFieldKey, boolean>>;
  busy: boolean;
  error: string | null;
  onChange: (studio: StudioDraft) => void;
  onSubmit: () => void;
  onBack: () => void;
};

const FIELDS: { key: StudioFieldKey; label: string; placeholder: string }[] = [
  {
    key: "name",
    label: "Studio name",
    placeholder: "Maria’s Hair Studio",
  },
  {
    key: "location",
    label: "Location",
    placeholder: "2841 Sunset Blvd, Los Angeles",
  },
  {
    key: "phone",
    label: "Phone",
    placeholder: "(323) 555-0147",
  },
];

export function StudioStep({
  studio,
  autofilled,
  busy,
  error,
  onChange,
  onSubmit,
  onBack,
}: StudioStepProps) {
  const autofillCount = FIELDS.filter((field) => autofilled[field.key]).length;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }

  return (
    <form className="auth-form auth-form-sticky" onSubmit={handleSubmit}>
      <div className="onboarding-form-scroll">
        <header className="auth-form-header">
          <h2 className="auth-title">Your studio</h2>
          <p className="onboarding-step-caption">Step 1 of 3</p>
        </header>

        {error ? <p className="auth-error">{error}</p> : null}

        <div className="auth-form-fields">
          {FIELDS.map((field) => (
            <div className="auth-field" key={field.key}>
              <div className="onboarding-field-label-row">
                <label htmlFor={`studio-${field.key}`}>{field.label}</label>
                {autofilled[field.key] ? (
                  <span className="onboarding-autofill-badge">Auto-filled</span>
                ) : null}
              </div>
              <input
                id={`studio-${field.key}`}
                className="auth-input"
                type={field.key === "phone" ? "tel" : "text"}
                placeholder={field.placeholder}
                disabled={busy}
                value={studio[field.key]}
                onChange={(event) =>
                  onChange({ ...studio, [field.key]: event.target.value })
                }
                required={field.key !== "phone"}
              />
            </div>
          ))}
        </div>

        {autofillCount > 0 ? (
          <div className="onboarding-autofill-banner">
            <CheckCircle2
              className="onboarding-autofill-banner-icon"
              size={18}
              strokeWidth={2}
              aria-hidden
            />
            <span>
              {autofillCount} field{autofillCount === 1 ? "" : "s"} auto-filled
              from Google. Tap to edit.
            </span>
          </div>
        ) : null}
      </div>

      <div className="auth-form-actions onboarding-sticky-actions onboarding-actions-row">
        <button
          type="button"
          className="auth-btn auth-btn-ghost"
          disabled={busy}
          onClick={onBack}
        >
          Back
        </button>
        <button
          type="submit"
          className="auth-btn auth-btn-primary"
          disabled={busy}
        >
          {busy ? "Saving…" : "Next — Business hours"}
        </button>
      </div>
    </form>
  );
}
