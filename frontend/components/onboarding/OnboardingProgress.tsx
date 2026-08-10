type OnboardingProgressProps = {
  current: 1 | 2 | 3;
};

export function OnboardingProgress({ current }: OnboardingProgressProps) {
  return (
    <div className="onboarding-progress" aria-label={`Step ${current} of 3`}>
      {[1, 2, 3].map((step) => (
        <div
          key={step}
          className={
            step <= current
              ? "onboarding-progress-seg is-active"
              : "onboarding-progress-seg"
          }
        />
      ))}
    </div>
  );
}
