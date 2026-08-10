"use client";

import { Link2, X } from "lucide-react";
import type { FormEvent } from "react";

import { OnboardingImportProgress } from "@/components/onboarding/OnboardingImportProgress";
import type {
  EnrichProgressEvent,
  OnboardingEnrichmentResult,
} from "@/lib/signup-api";

type WebsiteImportStepProps = {
  url: string;
  busy: boolean;
  preparing: boolean;
  events: EnrichProgressEvent[];
  result?: OnboardingEnrichmentResult | null;
  error: string | null;
  onUrlChange: (value: string) => void;
  onSubmit: () => void;
  onSkip: () => void;
};

export function WebsiteImportStep({
  url,
  busy,
  preparing,
  events,
  result = null,
  error,
  onUrlChange,
  onSubmit,
  onSkip,
}: WebsiteImportStepProps) {
  const showProgress = busy || events.length > 0 || Boolean(result);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit}>
      <div className="onboarding-import-hero">
        <div className="onboarding-import-hero-icon" aria-hidden>
          <Link2 size={22} strokeWidth={1.75} />
        </div>
        <h2 className="auth-title">Got a business page?</h2>
        <p className="auth-subtitle">Paste your Google or Yelp link.</p>
      </div>

      {error ? <p className="auth-error">{error}</p> : null}

      <div className="auth-form-fields">
        <div className="auth-field">
          <label className="sr-only" htmlFor="onboarding-website-url">
            Business page URL
          </label>
          <div className="onboarding-url-field">
            <span className="onboarding-url-leading" aria-hidden>
              <Link2 size={16} strokeWidth={1.75} />
            </span>
            <input
              id="onboarding-website-url"
              className="auth-input"
              type="text"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="g.co/maps/marias-hair-studio"
              disabled={busy}
              value={url}
              onChange={(event) => onUrlChange(event.target.value)}
            />
            {url ? (
              <button
                type="button"
                className="onboarding-url-clear"
                aria-label="Clear URL"
                disabled={busy}
                onClick={() => onUrlChange("")}
              >
                <X size={14} strokeWidth={2} />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {showProgress ? (
        <OnboardingImportProgress
          busy={busy}
          preparing={preparing}
          events={events}
          result={result}
        />
      ) : null}

      <div className="auth-form-actions">
        <button
          type="submit"
          className="auth-btn auth-btn-primary"
          disabled={busy || !url.trim()}
        >
          {busy ? "Importing…" : "Next"}
        </button>
        <button
          type="button"
          className="onboarding-skip-link"
          disabled={busy}
          onClick={onSkip}
        >
          Skip — I’ll type it in
        </button>
      </div>
    </form>
  );
}
