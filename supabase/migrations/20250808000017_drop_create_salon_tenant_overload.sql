-- PostgREST cannot disambiguate overloaded create_salon_tenant signatures
-- (PGRST203). Keep only the google_place_id variant.

DROP FUNCTION IF EXISTS public.create_salon_tenant(
  UUID,
  TEXT,
  TEXT,
  TEXT,
  TEXT
);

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
BEGIN
  IF p_name IS NULL OR btrim(p_name) = '' THEN
    RAISE EXCEPTION 'tenant name is required';
  END IF;
  IF p_timezone IS NULL OR btrim(p_timezone) = '' THEN
    RAISE EXCEPTION 'timezone is required';
  END IF;

  INSERT INTO tenants (name, address, timezone, google_place_id)
  VALUES (
    btrim(p_name),
    NULLIF(btrim(COALESCE(p_address, '')), ''),
    btrim(p_timezone),
    NULLIF(btrim(COALESCE(p_google_place_id, '')), '')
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
    'staff_id', v_staff_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_salon_tenant(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_salon_tenant(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
