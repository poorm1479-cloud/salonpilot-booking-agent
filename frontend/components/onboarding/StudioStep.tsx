"use client";

import type { FormEvent } from "react";

import { OnboardingStepHeader } from "@/components/onboarding/OnboardingStepHeader";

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

const FIELDS: {
  key: StudioFieldKey;
  label: string;
  placeholder: string;
  type: "text" | "tel";
  required: boolean;
}[] = [
  {
    key: "name",
    label: "Business name",
    placeholder: "e.g. Studio Lauren",
    type: "text",
    required: true,
  },
  {
    key: "phone",
    label: "Phone number",
    placeholder: "(555) 123-4567",
    type: "tel",
    required: false,
  },
  {
    key: "location",
    label: "Location",
    placeholder: "123 Main St, City, State",
    type: "text",
    required: true,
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
    <form className="ob-screen" onSubmit={handleSubmit}>
      <OnboardingStepHeader stepIndex={1} onBack={onBack} busy={busy} />

      <div className="ob-screen-scroll">
        <h2 className="ob-title">Your business</h2>
        <p className="ob-sub">
          Tell us about your salon. You can always change this later.
        </p>

        {error ? <p className="ob-msg ob-msg-error">{error}</p> : null}

        {FIELDS.map((field) => (
          <div className="ob-form-group" key={field.key}>
            <label htmlFor={`studio-${field.key}`}>
              {field.label}
              {autofilled[field.key] ? " · Auto-filled" : ""}
            </label>
            <input
              id={`studio-${field.key}`}
              type={field.type}
              placeholder={field.placeholder}
              disabled={busy}
              value={studio[field.key]}
              required={field.required}
              onChange={(event) =>
                onChange({ ...studio, [field.key]: event.target.value })
              }
            />
          </div>
        ))}

        {autofillCount > 0 ? (
          <div className="ob-hint is-ok">
            {autofillCount} field{autofillCount === 1 ? "" : "s"} auto-filled
            from your page. Tap to edit.
          </div>
        ) : null}
      </div>

      <div className="ob-actions">
        <button type="submit" className="ob-btn-primary" disabled={busy}>
          {busy ? "Saving…" : "Continue"}
        </button>
      </div>
    </form>
  );
}
