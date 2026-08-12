-- Profile avatar and salon brand logo for Settings → Edit profile.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_url TEXT;

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS logo_url TEXT;

COMMENT ON COLUMN public.profiles.avatar_url IS 'Public profile photo URL (Supabase Storage)';
COMMENT ON COLUMN public.tenants.logo_url IS 'Salon brand logo URL shown on booking page and dashboard';
