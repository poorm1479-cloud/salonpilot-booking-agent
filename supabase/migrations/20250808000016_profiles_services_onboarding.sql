-- Align profile onboarding statuses with services-first onboarding.
-- Name/username stay optional and are set later in Settings.

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_onboarding_status_check;

UPDATE public.profiles
SET onboarding_status = 'services_in_progress'
WHERE onboarding_status = 'profile_complete';

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_onboarding_status_check
  CHECK (
    onboarding_status IN (
      'pending',
      'intent_selected',
      'awaiting_invite',
      'services_in_progress',
      'services_confirmed',
      'done'
    )
  );
