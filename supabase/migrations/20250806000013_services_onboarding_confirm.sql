-- Extend services for SKAE confirm-save, and tenants for onboarding gate + amenities.

ALTER TABLE services
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'General',
  ADD COLUMN IF NOT EXISTS service_type TEXT NOT NULL DEFAULT 'core',
  ADD COLUMN IF NOT EXISTS requires_consultation BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS included_items JSONB,
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS price_min NUMERIC(10, 2),
  ADD COLUMN IF NOT EXISTS price_max NUMERIC(10, 2),
  ADD COLUMN IF NOT EXISTS price_unit TEXT;

-- Named constraints so re-runs / future alters are predictable.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'services_service_type_check'
  ) THEN
    ALTER TABLE services
      ADD CONSTRAINT services_service_type_check
      CHECK (service_type IN ('core', 'add_on', 'package', 'amenity'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'services_source_check'
  ) THEN
    ALTER TABLE services
      ADD CONSTRAINT services_source_check
      CHECK (source IN ('ai_extracted', 'manual', 'edited'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'services_price_unit_check'
  ) THEN
    ALTER TABLE services
      ADD CONSTRAINT services_price_unit_check
      CHECK (
        price_unit IS NULL
        OR price_unit IN ('fixed', 'starting_at', 'range', 'consultation_required')
      );
  END IF;
END $$;

COMMENT ON COLUMN services.price IS
  'Legacy single price used by booking lookups; prefer price_min/price_max when set';
COMMENT ON COLUMN services.duration_minutes IS
  'Required for confirmed bookable services (application enforces on bulk save)';

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS amenities TEXT[] NOT NULL DEFAULT '{}';

-- Bulk replace needs DELETE for authenticated dashboard clients.
DROP POLICY IF EXISTS services_tenant_delete ON services;
CREATE POLICY services_tenant_delete ON services
FOR DELETE USING (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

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

    INSERT INTO services (
      tenant_id,
      name,
      duration_minutes,
      price,
      price_min,
      price_max,
      price_unit,
      category,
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

CREATE OR REPLACE FUNCTION public.update_tenant_business_hours(
  p_tenant_id UUID,
  p_business_hours JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_completed TIMESTAMPTZ;
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id is required';
  END IF;
  IF p_business_hours IS NULL OR jsonb_typeof(p_business_hours) <> 'object' THEN
    RAISE EXCEPTION 'business_hours must be a JSON object';
  END IF;

  UPDATE tenants
  SET business_hours = p_business_hours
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
    'onboarding_completed_at', v_completed
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_tenant_business_hours(UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_tenant_business_hours(UUID, JSONB) TO service_role;
