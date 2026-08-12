-- Return every bookable window for the day; mark booked/past slots unavailable.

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
  v_is_past BOOLEAN;
  v_is_booked BOOLEAN;
  v_available BOOLEAN;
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

    v_is_past := v_skip_past AND (p_date + v_cursor) < v_now_local;
    v_is_booked := EXISTS (
      SELECT 1
      FROM bookings b
      WHERE b.tenant_id = v_tenant.id
        AND b.staff_id = v_staff.id
        AND b.status IN ('held', 'confirmed')
        AND b.start_time < v_slot_end
        AND b.end_time > v_slot_start
    );
    v_available := NOT v_is_past AND NOT v_is_booked;

    v_slots := v_slots || jsonb_build_array(
      jsonb_build_object(
        'date', to_char(p_date, 'YYYY-MM-DD'),
        'time', to_char(v_cursor, 'HH24:MI'),
        'staff_id', v_staff.id,
        'staff_name', v_staff.name,
        'available', v_available
      )
    );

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
      AND COALESCE((slot ->> 'available')::boolean, false)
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
