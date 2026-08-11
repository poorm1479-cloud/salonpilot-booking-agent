-- Public Book Link: narrow SECURITY DEFINER RPCs for anon.
-- FastAPI should call these with the anon key (not service_role) so table
-- access cannot invent arbitrary tenant_id / customer / booking rows if
-- application validation is wrong or bypassed.

CREATE OR REPLACE FUNCTION public._public_book_normalize_slug(p_slug TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_slug TEXT;
BEGIN
  v_slug := lower(btrim(COALESCE(p_slug, '')));
  IF v_slug !~ '^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$'
     OR length(v_slug) < 2
     OR length(v_slug) > 32 THEN
    RAISE EXCEPTION 'PB404:Booking page not found'
      USING ERRCODE = 'P0002';
  END IF;
  RETURN v_slug;
END;
$$;

CREATE OR REPLACE FUNCTION public._public_book_weekday_key(p_date DATE)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT (ARRAY['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])[
    EXTRACT(ISODOW FROM p_date)::INTEGER
  ];
$$;

-- Returns one row (open, close) when open; zero rows when closed that day.
CREATE OR REPLACE FUNCTION public._public_book_day_hours(
  p_hours JSONB,
  p_date DATE
)
RETURNS TABLE(open_t TIME, close_t TIME)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_key TEXT := public._public_book_weekday_key(p_date);
  v_entry JSONB;
  v_open TEXT;
  v_close TEXT;
  v_open_t TIME;
  v_close_t TIME;
BEGIN
  IF p_hours IS NULL OR NOT (p_hours ? v_key) THEN
    open_t := TIME '09:00';
    close_t := TIME '18:00';
    RETURN NEXT;
    RETURN;
  END IF;

  v_entry := p_hours -> v_key;
  IF v_entry IS NULL OR v_entry = 'null'::jsonb THEN
    RETURN;
  END IF;

  IF jsonb_typeof(v_entry) <> 'object' THEN
    RAISE EXCEPTION 'PB500:Business hours misconfigured'
      USING ERRCODE = 'P0001';
  END IF;

  v_open := v_entry ->> 'open';
  v_close := v_entry ->> 'close';
  IF v_open IS NULL OR v_close IS NULL THEN
    RAISE EXCEPTION 'PB500:Business hours misconfigured'
      USING ERRCODE = 'P0001';
  END IF;

  BEGIN
    v_open_t := v_open::TIME;
    v_close_t := v_close::TIME;
  EXCEPTION
    WHEN others THEN
      RAISE EXCEPTION 'PB500:Business hours misconfigured'
        USING ERRCODE = 'P0001';
  END;

  IF v_close_t <= v_open_t THEN
    RAISE EXCEPTION 'PB500:Business hours misconfigured'
      USING ERRCODE = 'P0001';
  END IF;

  open_t := v_open_t;
  close_t := v_close_t;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public._public_book_require_ready_tenant(p_slug TEXT)
RETURNS tenants
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_slug TEXT := public._public_book_normalize_slug(p_slug);
  v_tenant tenants%ROWTYPE;
BEGIN
  SELECT *
  INTO v_tenant
  FROM tenants t
  WHERE lower(t.public_slug) = v_slug
  LIMIT 1;

  IF NOT FOUND OR v_tenant.onboarding_completed_at IS NULL THEN
    RAISE EXCEPTION 'PB404:Booking page not found'
      USING ERRCODE = 'P0002';
  END IF;

  RETURN v_tenant;
END;
$$;

CREATE OR REPLACE FUNCTION public._public_book_default_staff(p_tenant_id UUID)
RETURNS staff
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff staff%ROWTYPE;
BEGIN
  SELECT *
  INTO v_staff
  FROM staff s
  WHERE s.tenant_id = p_tenant_id
    AND s.is_active = true
  ORDER BY s.created_at ASC, s.id ASC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PB400:No staff available'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN v_staff;
END;
$$;

CREATE OR REPLACE FUNCTION public._public_book_require_active_service(
  p_tenant_id UUID,
  p_service_id UUID
)
RETURNS services
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_service services%ROWTYPE;
BEGIN
  SELECT *
  INTO v_service
  FROM services s
  WHERE s.id = p_service_id
    AND s.tenant_id = p_tenant_id
    AND s.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PB400:Service is not available'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN v_service;
END;
$$;

CREATE OR REPLACE FUNCTION public._public_book_local_to_utc(
  p_date DATE,
  p_time TIME,
  p_timezone TEXT
)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
STABLE
AS $$
BEGIN
  RETURN (p_date + p_time) AT TIME ZONE p_timezone;
EXCEPTION
  WHEN others THEN
    RAISE EXCEPTION 'PB500:Tenant timezone misconfigured'
      USING ERRCODE = 'P0001';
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
        'requires_consultation', COALESCE(s.requires_consultation, false)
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

CREATE OR REPLACE FUNCTION public.list_public_book_slots(
  p_slug TEXT,
  p_service_id UUID,
  p_date DATE,
  p_staff_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant tenants%ROWTYPE;
  v_service services%ROWTYPE;
  v_staff staff%ROWTYPE;
  v_open TIME;
  v_close TIME;
  v_hours_found BOOLEAN := false;
  v_slot_start TIMESTAMPTZ;
  v_slot_end TIMESTAMPTZ;
  v_close_ts TIMESTAMPTZ;
  v_now_local TIMESTAMP;
  v_cursor TIME;
  v_duration INTERVAL;
  v_step INTERVAL := INTERVAL '30 minutes';
  v_slots JSONB := '[]'::jsonb;
  v_skip_past BOOLEAN;
BEGIN
  v_tenant := public._public_book_require_ready_tenant(p_slug);
  v_service := public._public_book_require_active_service(v_tenant.id, p_service_id);
  v_staff := public._public_book_default_staff(v_tenant.id);

  IF p_staff_id IS NOT NULL AND p_staff_id IS DISTINCT FROM v_staff.id THEN
    RAISE EXCEPTION 'PB400:Staff is not available'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT dh.open_t, dh.close_t
  INTO v_open, v_close
  FROM public._public_book_day_hours(v_tenant.business_hours, p_date) dh
  LIMIT 1;
  v_hours_found := FOUND;

  IF NOT v_hours_found THEN
    RETURN jsonb_build_object('slots', '[]'::jsonb);
  END IF;

  v_duration := make_interval(mins => v_service.duration_minutes);
  v_close_ts := public._public_book_local_to_utc(p_date, v_close, v_tenant.timezone);
  v_now_local := timezone(v_tenant.timezone, now());
  v_skip_past := (v_now_local::date = p_date);
  v_cursor := v_open;

  WHILE public._public_book_local_to_utc(p_date, v_cursor, v_tenant.timezone) + v_duration
        <= v_close_ts LOOP
    v_slot_start := public._public_book_local_to_utc(p_date, v_cursor, v_tenant.timezone);
    v_slot_end := v_slot_start + v_duration;

    IF NOT (
      v_skip_past
      AND (p_date + v_cursor) < v_now_local
    ) AND NOT EXISTS (
      SELECT 1
      FROM bookings b
      WHERE b.tenant_id = v_tenant.id
        AND b.staff_id = v_staff.id
        AND b.status IN ('held', 'confirmed')
        AND b.start_time < v_slot_end
        AND b.end_time > v_slot_start
    ) THEN
      v_slots := v_slots || jsonb_build_array(
        jsonb_build_object(
          'date', to_char(p_date, 'YYYY-MM-DD'),
          'time', to_char(v_cursor, 'HH24:MI'),
          'staff_id', v_staff.id,
          'staff_name', v_staff.name
        )
      );
    END IF;

    v_cursor := v_cursor + v_step;
  END LOOP;

  RETURN jsonb_build_object('slots', v_slots);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_public_booking(
  p_slug TEXT,
  p_service_id UUID,
  p_date DATE,
  p_time TEXT,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_staff_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant tenants%ROWTYPE;
  v_service services%ROWTYPE;
  v_staff staff%ROWTYPE;
  v_customer customers%ROWTYPE;
  v_booking bookings%ROWTYPE;
  v_open TIME;
  v_close TIME;
  v_hours_found BOOLEAN := false;
  v_time_raw TEXT;
  v_time TIME;
  v_name TEXT;
  v_phone TEXT;
  v_start TIMESTAMPTZ;
  v_end TIMESTAMPTZ;
  v_now_local TIMESTAMP;
  v_slots JSONB;
BEGIN
  v_name := btrim(COALESCE(p_customer_name, ''));
  IF v_name = '' THEN
    RAISE EXCEPTION 'PB422:Name is required'
      USING ERRCODE = 'P0001';
  END IF;
  IF char_length(v_name) > 120 THEN
    RAISE EXCEPTION 'PB422:Name is required'
      USING ERRCODE = 'P0001';
  END IF;

  v_phone := btrim(COALESCE(p_customer_phone, ''));
  IF v_phone !~ '^\+[1-9][0-9]{7,14}$' THEN
    RAISE EXCEPTION 'PB422:Enter a valid phone number'
      USING ERRCODE = 'P0001';
  END IF;

  v_time_raw := btrim(COALESCE(p_time, ''));
  IF v_time_raw ~ '^\d:\d{2}$' THEN
    v_time_raw := '0' || v_time_raw;
  END IF;
  IF v_time_raw !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RAISE EXCEPTION 'PB422:time must be HH:MM'
      USING ERRCODE = 'P0001';
  END IF;
  v_time := v_time_raw::TIME;

  v_tenant := public._public_book_require_ready_tenant(p_slug);
  v_service := public._public_book_require_active_service(v_tenant.id, p_service_id);
  v_staff := public._public_book_default_staff(v_tenant.id);

  IF p_staff_id IS NOT NULL AND p_staff_id IS DISTINCT FROM v_staff.id THEN
    RAISE EXCEPTION 'PB400:Staff is not available'
      USING ERRCODE = 'P0001';
  END IF;

  BEGIN
    v_now_local := timezone(v_tenant.timezone, now());
  EXCEPTION
    WHEN others THEN
      RAISE EXCEPTION 'PB500:Tenant timezone misconfigured'
        USING ERRCODE = 'P0001';
  END;

  IF (p_date + v_time) < v_now_local THEN
    RAISE EXCEPTION 'PB400:Cannot book a time in the past'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT dh.open_t, dh.close_t
  INTO v_open, v_close
  FROM public._public_book_day_hours(v_tenant.business_hours, p_date) dh
  LIMIT 1;
  v_hours_found := FOUND;

  IF NOT v_hours_found THEN
    RAISE EXCEPTION 'PB400:Salon is closed on this day'
      USING ERRCODE = 'P0001';
  END IF;

  v_slots := public.list_public_book_slots(
    p_slug,
    p_service_id,
    p_date,
    v_staff.id
  );
  IF NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(v_slots -> 'slots', '[]'::jsonb)) AS slot
    WHERE slot ->> 'time' = to_char(v_time, 'HH24:MI')
  ) THEN
    RAISE EXCEPTION 'PB409:That time is no longer available'
      USING ERRCODE = 'P0001';
  END IF;

  v_start := public._public_book_local_to_utc(p_date, v_time, v_tenant.timezone);
  v_end := v_start + make_interval(mins => v_service.duration_minutes);

  INSERT INTO customers (tenant_id, phone, name)
  VALUES (v_tenant.id, v_phone, v_name)
  ON CONFLICT (tenant_id, phone)
  DO UPDATE SET
    name = EXCLUDED.name
  WHERE customers.name IS DISTINCT FROM EXCLUDED.name
  RETURNING * INTO v_customer;

  IF NOT FOUND THEN
    SELECT *
    INTO v_customer
    FROM customers c
    WHERE c.tenant_id = v_tenant.id
      AND c.phone = v_phone;
  END IF;

  BEGIN
    INSERT INTO bookings (
      tenant_id,
      service_id,
      staff_id,
      customer_id,
      start_time,
      end_time,
      status
    )
    VALUES (
      v_tenant.id,
      v_service.id,
      v_staff.id,
      v_customer.id,
      v_start,
      v_end,
      'confirmed'
    )
    RETURNING * INTO v_booking;
  EXCEPTION
    WHEN exclusion_violation THEN
      RAISE EXCEPTION 'PB409:That time is no longer available'
        USING ERRCODE = 'P0001';
    WHEN SQLSTATE '23P01' THEN
      RAISE EXCEPTION 'PB409:That time is no longer available'
        USING ERRCODE = 'P0001';
  END;

  RETURN jsonb_build_object(
    'booking_id', v_booking.id,
    'status', v_booking.status,
    'service_name', v_service.name,
    'date', to_char(p_date, 'YYYY-MM-DD'),
    'time', to_char(v_time, 'HH24:MI'),
    'staff_name', v_staff.name,
    'customer_name', v_name
  );
END;
$$;

REVOKE ALL ON FUNCTION public._public_book_normalize_slug(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._public_book_weekday_key(DATE) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._public_book_day_hours(JSONB, DATE) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._public_book_require_ready_tenant(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._public_book_default_staff(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._public_book_require_active_service(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._public_book_local_to_utc(DATE, TIME, TEXT) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.get_public_book_page(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_public_book_slots(TEXT, UUID, DATE, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_public_booking(TEXT, UUID, DATE, TEXT, TEXT, TEXT, UUID) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_public_book_page(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_public_book_slots(TEXT, UUID, DATE, UUID) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_public_booking(TEXT, UUID, DATE, TEXT, TEXT, TEXT, UUID) TO anon, authenticated, service_role;
