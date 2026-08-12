-- Persist calendar/service color token on each service (stamped from category on save).
ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS tone TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'services_tone_check'
  ) THEN
    ALTER TABLE public.services
      ADD CONSTRAINT services_tone_check
      CHECK (
        tone IS NULL
        OR tone IN ('accent', 'ink', 'coral', 'teal', 'amber', 'sky')
      );
  END IF;
END $$;

COMMENT ON COLUMN public.services.tone IS
  'Calendar color token; typically stamped from category at save time.';

CREATE OR REPLACE FUNCTION public.replace_tenant_services(
  p_tenant_id UUID,
  p_services JSONB,
  p_amenities TEXT[] DEFAULT '{}'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item JSONB;
  v_count INTEGER := 0;
  v_completed TIMESTAMPTZ;
  v_tone TEXT;
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id is required';
  END IF;
  IF p_services IS NULL OR jsonb_typeof(p_services) <> 'array' THEN
    RAISE EXCEPTION 'services must be a JSON array';
  END IF;
  IF jsonb_array_length(p_services) = 0 THEN
    RAISE EXCEPTION 'services must not be empty';
  END IF;

  DELETE FROM services WHERE tenant_id = p_tenant_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_services)
  LOOP
    IF v_item->>'name' IS NULL OR btrim(v_item->>'name') = '' THEN
      RAISE EXCEPTION 'service name is required';
    END IF;
    IF v_item->>'duration_minutes' IS NULL THEN
      RAISE EXCEPTION 'duration_minutes is required for every service';
    END IF;

    v_tone := NULLIF(btrim(v_item->>'tone'), '');
    IF v_tone IS NOT NULL
       AND v_tone NOT IN ('accent', 'ink', 'coral', 'teal', 'amber', 'sky') THEN
      RAISE EXCEPTION 'invalid service tone: %', v_tone;
    END IF;

    INSERT INTO services (
      tenant_id,
      name,
      duration_minutes,
      price,
      price_min,
      price_max,
      price_unit,
      category,
      tone,
      service_type,
      requires_consultation,
      included_items,
      source,
      is_active
    )
    VALUES (
      p_tenant_id,
      btrim(v_item->>'name'),
      (v_item->>'duration_minutes')::INTEGER,
      CASE
        WHEN v_item ? 'price' AND v_item->>'price' IS NOT NULL
          THEN (v_item->>'price')::NUMERIC
        WHEN v_item ? 'price_min' AND v_item->>'price_min' IS NOT NULL
          THEN (v_item->>'price_min')::NUMERIC
        ELSE NULL
      END,
      CASE
        WHEN v_item ? 'price_min' AND v_item->>'price_min' IS NOT NULL
          THEN (v_item->>'price_min')::NUMERIC
        ELSE NULL
      END,
      CASE
        WHEN v_item ? 'price_max' AND v_item->>'price_max' IS NOT NULL
          THEN (v_item->>'price_max')::NUMERIC
        ELSE NULL
      END,
      NULLIF(v_item->>'price_unit', ''),
      COALESCE(NULLIF(btrim(v_item->>'category'), ''), 'General'),
      v_tone,
      COALESCE(NULLIF(v_item->>'service_type', ''), 'core'),
      COALESCE((v_item->>'requires_consultation')::BOOLEAN, false),
      CASE
        WHEN v_item ? 'included_items' AND jsonb_typeof(v_item->'included_items') = 'array'
          THEN v_item->'included_items'
        ELSE NULL
      END,
      COALESCE(NULLIF(v_item->>'source', ''), 'manual'),
      COALESCE((v_item->>'is_active')::BOOLEAN, true)
    );
    v_count := v_count + 1;
  END LOOP;

  UPDATE tenants
  SET amenities = COALESCE(p_amenities, '{}')
  WHERE id = p_tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenant not found: %', p_tenant_id;
  END IF;

  UPDATE tenants
  SET onboarding_completed_at = now()
  WHERE id = p_tenant_id
    AND onboarding_completed_at IS NULL
    AND business_hours IS NOT NULL
    AND business_hours <> '{}'::jsonb
    AND EXISTS (SELECT 1 FROM services WHERE tenant_id = p_tenant_id);

  SELECT onboarding_completed_at INTO v_completed
  FROM tenants
  WHERE id = p_tenant_id;

  RETURN jsonb_build_object(
    'tenant_id', p_tenant_id,
    'service_count', v_count,
    'onboarding_completed_at', v_completed
  );
END;
$$;

REVOKE ALL ON FUNCTION public.replace_tenant_services(UUID, JSONB, TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.replace_tenant_services(UUID, JSONB, TEXT[]) TO service_role;
