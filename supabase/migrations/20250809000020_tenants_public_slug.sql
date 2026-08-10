-- Public Book Link slug for /book/{slug} pages.

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS public_slug TEXT;

CREATE OR REPLACE FUNCTION public.slugify_tenant_name(p_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_slug TEXT;
BEGIN
  v_slug := lower(btrim(COALESCE(p_name, '')));
  v_slug := regexp_replace(v_slug, '[^a-z0-9]+', '-', 'g');
  v_slug := regexp_replace(v_slug, '^-+|-+$', '', 'g');
  IF length(v_slug) < 2 THEN
    v_slug := 'salon';
  END IF;
  IF length(v_slug) > 32 THEN
    v_slug := left(v_slug, 32);
    v_slug := regexp_replace(v_slug, '-+$', '', 'g');
    IF length(v_slug) < 2 THEN
      v_slug := 'salon';
    END IF;
  END IF;
  RETURN v_slug;
END;
$$;

CREATE OR REPLACE FUNCTION public.allocate_tenant_public_slug(p_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
  v_base TEXT;
  v_candidate TEXT;
  v_suffix INTEGER := 2;
BEGIN
  v_base := public.slugify_tenant_name(p_name);
  v_candidate := v_base;

  WHILE EXISTS (
    SELECT 1
    FROM tenants t
    WHERE t.public_slug IS NOT NULL
      AND lower(t.public_slug) = lower(v_candidate)
  ) LOOP
    v_candidate := left(v_base, GREATEST(1, 32 - (length(v_suffix::text) + 1)))
      || '-'
      || v_suffix::text;
    v_suffix := v_suffix + 1;
  END LOOP;

  RETURN v_candidate;
END;
$$;

-- Backfill existing tenants.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT id, name
    FROM tenants
    WHERE public_slug IS NULL
    ORDER BY created_at ASC
  LOOP
    UPDATE tenants
    SET public_slug = public.allocate_tenant_public_slug(r.name)
    WHERE id = r.id;
  END LOOP;
END;
$$;

ALTER TABLE tenants
  ALTER COLUMN public_slug SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS tenants_public_slug_lower_uidx
  ON public.tenants (lower(public_slug));

ALTER TABLE tenants
  DROP CONSTRAINT IF EXISTS tenants_public_slug_format_chk;

ALTER TABLE tenants
  ADD CONSTRAINT tenants_public_slug_format_chk
  CHECK (
    public_slug ~ '^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$'
    AND length(public_slug) BETWEEN 2 AND 32
  );

-- Mint public_slug on salon creation.
CREATE OR REPLACE FUNCTION public.create_salon_tenant(
  p_owner_auth_user_id UUID,
  p_name TEXT,
  p_address TEXT,
  p_timezone TEXT,
  p_staff_display_name TEXT DEFAULT 'Owner',
  p_google_place_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID;
  v_member_id UUID;
  v_staff_id UUID;
  v_slug TEXT;
BEGIN
  IF p_name IS NULL OR btrim(p_name) = '' THEN
    RAISE EXCEPTION 'tenant name is required';
  END IF;
  IF p_timezone IS NULL OR btrim(p_timezone) = '' THEN
    RAISE EXCEPTION 'timezone is required';
  END IF;

  v_slug := public.allocate_tenant_public_slug(p_name);

  INSERT INTO tenants (name, address, timezone, google_place_id, public_slug)
  VALUES (
    btrim(p_name),
    NULLIF(btrim(COALESCE(p_address, '')), ''),
    btrim(p_timezone),
    NULLIF(btrim(COALESCE(p_google_place_id, '')), ''),
    v_slug
  )
  RETURNING id INTO v_tenant_id;

  INSERT INTO tenant_members (tenant_id, auth_user_id, role)
  VALUES (v_tenant_id, p_owner_auth_user_id, 'owner')
  RETURNING id INTO v_member_id;

  INSERT INTO staff (tenant_id, tenant_member_id, name, is_active)
  VALUES (
    v_tenant_id,
    v_member_id,
    COALESCE(NULLIF(btrim(p_staff_display_name), ''), 'Owner'),
    true
  )
  RETURNING id INTO v_staff_id;

  RETURN jsonb_build_object(
    'tenant_id', v_tenant_id,
    'staff_id', v_staff_id,
    'public_slug', v_slug
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_salon_tenant(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_salon_tenant(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.slugify_tenant_name(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.slugify_tenant_name(TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.allocate_tenant_public_slug(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.allocate_tenant_public_slug(TEXT) TO service_role;
