-- Owner-facing booking rules (Settings → Booking Rules).
-- auto_confirm_enabled drives public book create status (confirmed vs held).

CREATE TABLE IF NOT EXISTS public.tenant_booking_rules (
  tenant_id UUID PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  buffer_minutes INTEGER
    CHECK (buffer_minutes IS NULL OR buffer_minutes > 0),
  advance_days INTEGER NOT NULL DEFAULT 30
    CHECK (advance_days > 0),
  auto_confirm_enabled BOOLEAN NOT NULL DEFAULT false,
  cancellation_hours INTEGER NOT NULL DEFAULT 24
    CHECK (cancellation_hours > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.tenant_booking_rules IS
  'Per-tenant booking rules from Settings; auto_confirm_enabled controls public book status';
COMMENT ON COLUMN public.tenant_booking_rules.buffer_minutes IS
  'Gap between appointments in minutes; NULL means off';
COMMENT ON COLUMN public.tenant_booking_rules.advance_days IS
  'How many days ahead clients can book';
COMMENT ON COLUMN public.tenant_booking_rules.auto_confirm_enabled IS
  'When true, public bookings are confirmed immediately; otherwise held pending approval';
COMMENT ON COLUMN public.tenant_booking_rules.cancellation_hours IS
  'Minimum notice hours for cancellations';

CREATE OR REPLACE FUNCTION public.set_tenant_booking_rules_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tenant_booking_rules_set_updated_at
  ON public.tenant_booking_rules;

CREATE TRIGGER tenant_booking_rules_set_updated_at
  BEFORE UPDATE ON public.tenant_booking_rules
  FOR EACH ROW
  EXECUTE PROCEDURE public.set_tenant_booking_rules_updated_at();

ALTER TABLE public.tenant_booking_rules ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_booking_rules_tenant_select
  ON public.tenant_booking_rules
  FOR SELECT
  USING (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY tenant_booking_rules_tenant_insert
  ON public.tenant_booking_rules
  FOR INSERT
  WITH CHECK (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY tenant_booking_rules_tenant_update
  ON public.tenant_booking_rules
  FOR UPDATE
  USING (tenant_id IN (SELECT public.auth_user_tenant_ids()))
  WITH CHECK (tenant_id IN (SELECT public.auth_user_tenant_ids()));

GRANT SELECT, INSERT, UPDATE ON TABLE public.tenant_booking_rules TO authenticated;

-- Recreate create_public_booking with auto-confirm status + optional customer email.
DROP FUNCTION IF EXISTS public.create_public_booking(TEXT, UUID, DATE, TEXT, TEXT, TEXT, UUID);

CREATE OR REPLACE FUNCTION public.create_public_booking(
  p_slug TEXT,
  p_service_id UUID,
  p_date DATE,
  p_time TEXT,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_staff_id UUID DEFAULT NULL,
  p_customer_email TEXT DEFAULT NULL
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
  v_email TEXT;
  v_start TIMESTAMPTZ;
  v_end TIMESTAMPTZ;
  v_now_local TIMESTAMP;
  v_slots JSONB;
  v_auto_confirm BOOLEAN := false;
  v_status TEXT;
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

  v_email := lower(btrim(COALESCE(p_customer_email, '')));
  IF v_email = '' THEN
    v_email := NULL;
  ELSIF v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR char_length(v_email) > 254 THEN
    RAISE EXCEPTION 'PB422:Enter a valid email address'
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

  SELECT COALESCE(
    (
      SELECT rbr.auto_confirm_enabled
      FROM public.tenant_booking_rules rbr
      WHERE rbr.tenant_id = v_tenant.id
    ),
    false
  )
  INTO v_auto_confirm;

  v_status := CASE WHEN v_auto_confirm THEN 'confirmed' ELSE 'held' END;

  v_start := public._public_book_local_to_utc(p_date, v_time, v_tenant.timezone);
  v_end := v_start + make_interval(mins => v_service.duration_minutes);

  INSERT INTO customers (tenant_id, phone, name, email)
  VALUES (v_tenant.id, v_phone, v_name, v_email)
  ON CONFLICT (tenant_id, phone)
  DO UPDATE SET
    name = EXCLUDED.name,
    email = COALESCE(EXCLUDED.email, customers.email)
  WHERE customers.name IS DISTINCT FROM EXCLUDED.name
     OR (EXCLUDED.email IS NOT NULL AND customers.email IS DISTINCT FROM EXCLUDED.email)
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
      v_status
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
    'customer_name', v_name,
    'salon_name', v_tenant.name,
    'customer_email', v_email,
    'tenant_id', v_tenant.id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_public_booking(TEXT, UUID, DATE, TEXT, TEXT, TEXT, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_public_booking(TEXT, UUID, DATE, TEXT, TEXT, TEXT, UUID, TEXT) TO anon, authenticated, service_role;
