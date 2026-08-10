-- Persist pricing choice from onboarding and unlock hours → pricing step.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS selected_plan TEXT
    CHECK (
      selected_plan IS NULL
      OR selected_plan IN ('free', 'pro', 'salon')
    );

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_onboarding_status_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_onboarding_status_check
  CHECK (
    onboarding_status IN (
      'pending',
      'intent_selected',
      'awaiting_invite',
      'services_in_progress',
      'services_confirmed',
      'hours_confirmed',
      'done'
    )
  );
