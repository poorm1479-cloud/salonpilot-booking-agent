"use client";

import { useState } from "react";

type OnboardingDoneStepProps = {
  bookUrl: string | null;
  busy?: boolean;
  onGoDashboard: () => void;
};

export function OnboardingDoneStep({
  bookUrl,
  busy = false,
  onGoDashboard,
}: OnboardingDoneStepProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    if (!bookUrl) {
      return;
    }
    try {
      await navigator.clipboard.writeText(bookUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="ob-screen">
      <div className="ob-done-area">
        <div className="ob-done-check" aria-hidden>
          <svg viewBox="0 0 40 40" fill="none">
            <path
              d="M10 20L17 27L30 13"
              stroke="white"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <h2 className="ob-done-title">You&apos;re all set!</h2>
        <p className="ob-done-sub">
          Your booking page is live. Share it with your clients.
        </p>

        {bookUrl ? (
          <div className="ob-url-preview">{bookUrl.replace(/^https?:\/\//, "")}</div>
        ) : (
          <div className="ob-url-preview">Your booking link is ready</div>
        )}

        <button
          type="button"
          className="ob-btn-primary"
          style={{ maxWidth: 300 }}
          disabled={busy}
          onClick={onGoDashboard}
        >
          Go to my dashboard
        </button>
        <button
          type="button"
          className="ob-btn-text"
          style={{ marginTop: 8 }}
          disabled={busy || !bookUrl}
          onClick={() => {
            void handleCopy();
          }}
        >
          {copied ? "Copied!" : "Copy booking link"}
        </button>
      </div>
    </div>
  );
}
