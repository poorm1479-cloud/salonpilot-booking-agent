"use client";

type OnboardingStepHeaderProps = {
  /** 0-based index of the current step among the 4 wizard steps */
  stepIndex: 0 | 1 | 2 | 3;
  onBack?: () => void;
  busy?: boolean;
  backLabel?: string;
};

export function OnboardingStepHeader({
  stepIndex,
  onBack,
  busy = false,
  backLabel = "←",
}: OnboardingStepHeaderProps) {
  return (
    <div className="ob-header">
      {onBack ? (
        <button
          type="button"
          className="ob-back"
          disabled={busy}
          onClick={onBack}
          aria-label="Go back"
        >
          {backLabel}
        </button>
      ) : (
        <div className="ob-header-spacer" />
      )}

      <div className="ob-step-dots" aria-label={`Step ${stepIndex + 1} of 4`}>
        {[0, 1, 2, 3].map((i) => {
          const className =
            i < stepIndex
              ? "ob-step-dot is-done"
              : i === stepIndex
                ? "ob-step-dot is-active"
                : "ob-step-dot";
          return <div key={i} className={className} />;
        })}
      </div>

      <div className="ob-header-spacer" />
    </div>
  );
}
