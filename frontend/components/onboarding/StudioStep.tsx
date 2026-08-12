"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

import { OnboardingStepHeader } from "@/components/onboarding/OnboardingStepHeader";
import {
  fetchIanaTimezones,
  resolveTimezoneFromZip,
  SignupApiError,
} from "@/lib/http/signup";

export type StudioDraft = {
  name: string;
  location: string;
  phone: string;
  zipCode: string;
  timezone: string;
};

type StudioFieldKey = "name" | "location" | "phone";

type StudioStepProps = {
  studio: StudioDraft;
  autofilled: Partial<Record<keyof StudioDraft, boolean>>;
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
  autoComplete?: string;
}[] = [
  {
    key: "name",
    label: "Business name",
    placeholder: "e.g. Studio Lauren",
    type: "text",
    required: true,
    autoComplete: "organization",
  },
  {
    key: "phone",
    label: "Phone number",
    placeholder: "(555) 123-4567",
    type: "tel",
    required: false,
    autoComplete: "tel",
  },
  {
    key: "location",
    label: "Address",
    placeholder: "123 Main St, City, State",
    type: "text",
    required: true,
    autoComplete: "street-address",
  },
];

const ZIP_TIMEZONE_DEBOUNCE_MS = 450;

export function StudioStep({
  studio,
  autofilled,
  busy,
  error,
  onChange,
  onSubmit,
  onBack,
}: StudioStepProps) {
  const [ianaTimezones, setIanaTimezones] = useState<string[]>([]);
  const [autoResolvedTimezone, setAutoResolvedTimezone] = useState<string | null>(
    null,
  );
  const [timezoneResolveBusy, setTimezoneResolveBusy] = useState(false);
  const [timezoneResolveError, setTimezoneResolveError] = useState<string | null>(
    null,
  );
  const lastResolvedZipRef = useRef<string | null>(null);
  const studioRef = useRef(studio);
  studioRef.current = studio;

  const autofillCount = (
    [
      autofilled.name,
      autofilled.location,
      autofilled.phone,
      autofilled.zipCode,
    ] as boolean[]
  ).filter(Boolean).length;

  useEffect(() => {
    let cancelled = false;
    void fetchIanaTimezones()
      .then((zones) => {
        if (!cancelled) {
          setIanaTimezones(zones);
        }
      })
      .catch(() => {
        // Select still works with the current timezone value.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const zip = studio.zipCode.trim();
    if (zip.length < 5) {
      setTimezoneResolveBusy(false);
      setTimezoneResolveError(null);
      setAutoResolvedTimezone(null);
      if (zip.length === 0) {
        lastResolvedZipRef.current = null;
      }
      return;
    }

    if (zip === lastResolvedZipRef.current) {
      return;
    }

    const timer = window.setTimeout(() => {
      void (async () => {
        setTimezoneResolveBusy(true);
        setTimezoneResolveError(null);
        try {
          const resolved = await resolveTimezoneFromZip(zip);
          lastResolvedZipRef.current = zip;
          setAutoResolvedTimezone(resolved);
          onChange({ ...studioRef.current, timezone: resolved });
        } catch (err) {
          lastResolvedZipRef.current = null;
          setAutoResolvedTimezone(null);
          setTimezoneResolveError(
            err instanceof SignupApiError
              ? err.message
              : "Could not detect timezone from zip code.",
          );
        } finally {
          setTimezoneResolveBusy(false);
        }
      })();
    }, ZIP_TIMEZONE_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [onChange, studio.zipCode]);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }

  const formBusy = busy || timezoneResolveBusy;
  const canContinue =
    studio.name.trim() &&
    studio.location.trim() &&
    studio.zipCode.trim() &&
    studio.timezone.trim() &&
    !formBusy;

  return (
    <form className="ob-screen" onSubmit={handleSubmit}>
      <OnboardingStepHeader stepIndex={1} onBack={onBack} busy={formBusy} />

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
              autoComplete={field.autoComplete}
              placeholder={field.placeholder}
              disabled={formBusy}
              value={studio[field.key]}
              required={field.required}
              onChange={(event) =>
                onChange({ ...studio, [field.key]: event.target.value })
              }
            />
          </div>
        ))}

        <div className="ob-form-group">
          <label htmlFor="studio-zipCode">
            Zip code
            {autofilled.zipCode ? " · Auto-filled" : ""}
          </label>
          <input
            id="studio-zipCode"
            type="text"
            inputMode="numeric"
            autoComplete="postal-code"
            placeholder="e.g. 90210"
            disabled={formBusy}
            value={studio.zipCode}
            required
            onChange={(event) =>
              onChange({ ...studio, zipCode: event.target.value })
            }
          />
        </div>

        <div className="ob-form-group">
          <label htmlFor="studio-timezone">Timezone</label>
          <select
            id="studio-timezone"
            disabled={formBusy || ianaTimezones.length === 0}
            value={studio.timezone}
            required
            onChange={(event) =>
              onChange({ ...studio, timezone: event.target.value })
            }
          >
            <option value="" disabled>
              {autoResolvedTimezone
                ? "Select timezone…"
                : "Enter zip code to detect…"}
            </option>
            {(ianaTimezones.length > 0
              ? ianaTimezones
              : studio.timezone
                ? [studio.timezone]
                : []
            ).map((tz) => (
              <option key={tz} value={tz}>
                {tz}
                {tz === autoResolvedTimezone ? " (detected)" : ""}
              </option>
            ))}
          </select>
          {timezoneResolveBusy ? (
            <p className="ob-field-hint">Detecting timezone from zip code…</p>
          ) : null}
          {!timezoneResolveBusy && autoResolvedTimezone ? (
            <p className="ob-field-hint">
              Detected from zip: {autoResolvedTimezone}
            </p>
          ) : null}
          {!timezoneResolveBusy &&
          !autoResolvedTimezone &&
          studio.zipCode.trim().length < 5 ? (
            <p className="ob-field-hint">
              Enter your zip code to auto-detect timezone.
            </p>
          ) : null}
          {timezoneResolveError ? (
            <p className="ob-msg ob-msg-error ob-field-error-inline">
              {timezoneResolveError}
            </p>
          ) : null}
        </div>

        {autofillCount > 0 ? (
          <div className="ob-hint is-ok">
            {autofillCount} field{autofillCount === 1 ? "" : "s"} auto-filled
            from your page. Tap to edit.
          </div>
        ) : null}
      </div>

      <div className="ob-actions">
        <button
          type="submit"
          className="ob-btn-primary"
          disabled={formBusy || !canContinue}
        >
          {busy ? "Saving…" : "Continue"}
        </button>
      </div>
    </form>
  );
}
