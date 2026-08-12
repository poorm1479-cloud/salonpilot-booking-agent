-- Public book RPC smoke checks (anon execute + ready-tenant gate).
-- Usage: supabase db query --local -f supabase/tests/verify_public_book_rpcs.sql

DO $$
DECLARE
  v_tenant_id UUID;
  v_staff_id UUID;
  v_service_id UUID;
  v_page JSONB;
  v_slots JSONB;
  v_booking JSONB;
  v_open_date DATE := CURRENT_DATE + 14;
  -- Pick a weekday that is open under default hours (always, since defaults are 9-18).
BEGIN
  INSERT INTO tenants (
    name,
    timezone,
    public_slug,
    onboarding_completed_at,
    business_hours
  )
  VALUES (
    'Public Book RPC Salon',
    'America/Los_Angeles',
    'pb-rpc-salon',
    now(),
    NULL
  )
  RETURNING id INTO v_tenant_id;

  INSERT INTO staff (tenant_id, name, is_active)
  VALUES (v_tenant_id, 'Alex', true)
  RETURNING id INTO v_staff_id;

  INSERT INTO services (tenant_id, name, duration_minutes, is_active)
  VALUES (v_tenant_id, 'Cut', 60, true)
  RETURNING id INTO v_service_id;

  -- Incomplete onboarding must not be visible.
  UPDATE tenants SET onboarding_completed_at = NULL WHERE id = v_tenant_id;
  BEGIN
    PERFORM set_config('role', 'anon', true);
    PERFORM get_public_book_page('pb-rpc-salon');
    RAISE EXCEPTION 'expected PB404 for incomplete onboarding';
  EXCEPTION
    WHEN SQLSTATE 'P0002' THEN
      RAISE NOTICE 'PASS: incomplete onboarding hidden from anon page RPC';
  END;

  PERFORM set_config('role', 'postgres', true);
  UPDATE tenants SET onboarding_completed_at = now() WHERE id = v_tenant_id;

  PERFORM set_config('role', 'anon', true);
  v_page := get_public_book_page('pb-rpc-salon');
  IF v_page->>'slug' IS DISTINCT FROM 'pb-rpc-salon' THEN
    RAISE EXCEPTION 'page slug mismatch: %', v_page;
  END IF;
  IF jsonb_array_length(v_page->'services') <> 1 THEN
    RAISE EXCEPTION 'expected 1 service, got %', v_page->'services';
  END IF;
  RAISE NOTICE 'PASS: anon get_public_book_page';

  v_slots := list_public_book_slots(
    'pb-rpc-salon',
    v_service_id,
    v_open_date,
    NULL
  );
  IF jsonb_array_length(v_slots->'slots') < 1 THEN
    RAISE EXCEPTION 'expected free slots, got %', v_slots;
  END IF;
  RAISE NOTICE 'PASS: anon list_public_book_slots';

  v_booking := create_public_booking(
    'pb-rpc-salon',
    v_service_id,
    v_open_date,
    (
      SELECT slot ->> 'time'
      FROM jsonb_array_elements(v_slots->'slots') AS slot
      WHERE COALESCE((slot ->> 'available')::boolean, true)
      LIMIT 1
    ),
    'Ada Lovelace',
    '+15551234567',
    NULL
  );
  IF v_booking->>'booking_id' IS NULL THEN
    RAISE EXCEPTION 'create_public_booking missing booking_id: %', v_booking;
  END IF;
  IF v_booking->>'status' IS DISTINCT FROM 'held' THEN
    RAISE EXCEPTION 'expected held status by default, got %', v_booking;
  END IF;
  RAISE NOTICE 'PASS: anon create_public_booking (held by default)';

  -- Auto-confirm should create confirmed bookings.
  PERFORM set_config('role', 'postgres', true);
  INSERT INTO tenant_booking_rules (tenant_id, auto_confirm_enabled)
  VALUES (v_tenant_id, true)
  ON CONFLICT (tenant_id) DO UPDATE
    SET auto_confirm_enabled = EXCLUDED.auto_confirm_enabled;

  v_slots := list_public_book_slots(
    'pb-rpc-salon',
    v_service_id,
    v_open_date + 1,
    NULL
  );
  PERFORM set_config('role', 'anon', true);
  v_booking := create_public_booking(
    'pb-rpc-salon',
    v_service_id,
    v_open_date + 1,
    (
      SELECT slot ->> 'time'
      FROM jsonb_array_elements(v_slots->'slots') AS slot
      WHERE COALESCE((slot ->> 'available')::boolean, true)
      LIMIT 1
    ),
    'Ada Lovelace',
    '+15551234568',
    NULL,
    'ada@example.com'
  );
  IF v_booking->>'status' IS DISTINCT FROM 'confirmed' THEN
    RAISE EXCEPTION 'expected confirmed status with auto-confirm, got %', v_booking;
  END IF;
  RAISE NOTICE 'PASS: anon create_public_booking (auto-confirm)';

  -- Raw table access as anon must fail (no GRANT).
  BEGIN
    PERFORM set_config('role', 'anon', true);
    PERFORM count(*) FROM bookings;
    RAISE EXCEPTION 'anon must not SELECT bookings';
  EXCEPTION
    WHEN insufficient_privilege THEN
      RAISE NOTICE 'PASS: anon cannot SELECT bookings directly';
  END;

  PERFORM set_config('role', 'postgres', true);
  DELETE FROM tenants WHERE id = v_tenant_id;
END;
$$;
