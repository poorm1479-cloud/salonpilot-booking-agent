-- Align profiles.selected_plan with landing pricing: basic / plus / premium.

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_selected_plan_check;

UPDATE public.profiles
SET selected_plan = CASE selected_plan
  WHEN 'free' THEN 'basic'
  WHEN 'pro' THEN 'plus'
  WHEN 'salon' THEN 'premium'
  ELSE selected_plan
END
WHERE selected_plan IN ('free', 'pro', 'salon');

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_selected_plan_check
  CHECK (
    selected_plan IS NULL
    OR selected_plan IN ('basic', 'plus', 'premium')
  );
