-- Service photo URL + persist image_url through bulk replace and public book page.

ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS image_url TEXT;

COMMENT ON COLUMN public.services.image_url IS
  'Optional public URL for a service menu photo (Supabase Storage).';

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

    v_image_url := NULLIF(btrim(v_item->>'image_url'), '');
    IF v_image_url IS NOT NULL AND length(v_image_url) > 2048 THEN
      RAISE EXCEPTION 'image_url too long (max 2048 characters)';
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

-- Public book page: expose tone + image_url on each service.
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
        'image_url', s.image_url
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

-- Supabase Storage bucket for service menu photos (public read).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'service-images',
  'service-images',
  true,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS service_images_public_read ON storage.objects;
CREATE POLICY service_images_public_read ON storage.objects
FOR SELECT
TO public
USING (bucket_id = 'service-images');

DROP POLICY IF EXISTS service_images_tenant_insert ON storage.objects;
CREATE POLICY service_images_tenant_insert ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'service-images'
  AND (storage.foldername(name))[1] IN (
    SELECT tm.tenant_id::text
    FROM tenant_members tm
    WHERE tm.auth_user_id = auth.uid()
  )
);

DROP POLICY IF EXISTS service_images_tenant_update ON storage.objects;
CREATE POLICY service_images_tenant_update ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'service-images'
  AND (storage.foldername(name))[1] IN (
    SELECT tm.tenant_id::text
    FROM tenant_members tm
    WHERE tm.auth_user_id = auth.uid()
  )
);

DROP POLICY IF EXISTS service_images_tenant_delete ON storage.objects;
CREATE POLICY service_images_tenant_delete ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'service-images'
  AND (storage.foldername(name))[1] IN (
    SELECT tm.tenant_id::text
    FROM tenant_members tm
    WHERE tm.auth_user_id = auth.uid()
  )
);
