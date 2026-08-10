"use client";

import type { FormEvent } from "react";

import { OnboardingStepHeader } from "@/components/onboarding/OnboardingStepHeader";

type WebsiteImportStepProps = {
  url: string;
  busy: boolean;
  error: string | null;
  onUrlChange: (value: string) => void;
  onSubmit: () => void;
  onSkip: () => void;
};

export function WebsiteImportStep({
  url,
  busy,
  error,
  onUrlChange,
  onSubmit,
  onSkip,
}: WebsiteImportStepProps) {
  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }

  return (
    <form className="ob-screen" onSubmit={handleSubmit}>
      <OnboardingStepHeader stepIndex={0} busy={busy} />

      <h2 className="ob-title">Your website</h2>
      <p className="ob-sub">
        Got a website or social page? We&apos;ll import your business info
        automatically.
      </p>

      {error ? <p className="ob-msg ob-msg-error">{error}</p> : null}

      <div className="ob-form-group">
        <label htmlFor="onboarding-website-url">Website or social URL</label>
        <input
          id="onboarding-website-url"
          type="text"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="https://yoursalon.com"
          disabled={busy}
          value={url}
          onChange={(event) => onUrlChange(event.target.value)}
        />
      </div>

      <div className="ob-spacer" />

      <button
        type="submit"
        className="ob-btn-primary"
        disabled={busy || !url.trim()}
      >
        Import my info
      </button>
      <button
        type="button"
        className="ob-btn-secondary"
        style={{ marginTop: 10 }}
        disabled={busy}
        onClick={onSkip}
      >
        Enter details manually
      </button>
      <div className="ob-bottom-space" />
    </form>
  );
}
