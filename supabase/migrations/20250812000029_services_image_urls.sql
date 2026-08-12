-- Multiple service photos per menu item.

ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS image_urls TEXT[];

COMMENT ON COLUMN public.services.image_urls IS
  'Optional public URLs for service menu photos (Supabase Storage).';

UPDATE public.services
SET image_urls = ARRAY[image_url]
WHERE image_url IS NOT NULL
  AND (image_urls IS NULL OR cardinality(image_urls) = 0);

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
  v_image_url TEXT;
  v_image_urls TEXT[];
  v_url TEXT;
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

    v_image_urls := NULL;
    IF v_item ? 'image_urls' AND jsonb_typeof(v_item->'image_urls') = 'array' THEN
      SELECT COALESCE(array_agg(btrim(elem)), '{}')
      INTO v_image_urls
      FROM jsonb_array_elements_text(v_item->'image_urls') AS elem
      WHERE btrim(elem) <> '';
      IF v_image_urls IS NOT NULL AND cardinality(v_image_urls) = 0 THEN
        v_image_urls := NULL;
      END IF;
    END IF;

    v_image_url := NULLIF(btrim(v_item->>'image_url'), '');
    IF v_image_urls IS NOT NULL THEN
      v_image_url := v_image_urls[1];
    END IF;

    IF v_image_url IS NOT NULL AND length(v_image_url) > 2048 THEN
      RAISE EXCEPTION 'image_url too long (max 2048 characters)';
    END IF;

    IF v_image_urls IS NOT NULL THEN
      FOREACH v_url IN ARRAY v_image_urls
      LOOP
        IF length(v_url) > 2048 THEN
          RAISE EXCEPTION 'image_urls entry too long (max 2048 characters)';
        END IF;
      END LOOP;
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
      image_url,
      image_urls,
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
      v_image_url,
      v_image_urls,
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

CREATE OR REPLACE FUNCTION public.get_public_book_page(p_slug TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant tenants%ROWTYPE;
  v_services JSONB;
BEGIN
  v_tenant := public._public_book_require_ready_tenant(p_slug);

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'name', s.name,
        'duration_minutes', s.duration_minutes,
        'price_min', s.price_min,
        'price_max', s.price_max,
        'price_unit', s.price_unit,
        'category', COALESCE(s.category, 'General'),
        'requires_consultation', COALESCE(s.requires_consultation, false),
        'tone', s.tone,
        'image_url', s.image_url,
        'image_urls', COALESCE(to_jsonb(s.image_urls), '[]'::jsonb)
      )
      ORDER BY s.created_at ASC, s.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_services
  FROM services s
  WHERE s.tenant_id = v_tenant.id
    AND s.is_active = true;

  IF v_services = '[]'::jsonb THEN
    RAISE EXCEPTION 'PB404:Booking page not found'
      USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'slug', v_tenant.public_slug,
    'name', v_tenant.name,
    'address', NULLIF(btrim(COALESCE(v_tenant.address, '')), ''),
    'timezone', v_tenant.timezone,
    'business_hours', v_tenant.business_hours,
    'amenities', to_jsonb(COALESCE(v_tenant.amenities, '{}'::text[])),
    'services', v_services
  );
END;
$$;
