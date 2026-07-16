-- Run after: supabase db reset
-- Usage: psql "$DATABASE_URL" -f supabase/tests/verify_exclusion_and_rls.sql
-- Expect: NOTICE lines confirming pass; raises on failure.

DO $$
DECLARE
  t1 UUID;
  t2 UUID;
  s2 UUID;
  svc1 UUID;
  svc2 UUID;
  st1 UUID;
  owner_id UUID := '11111111-1111-1111-1111-111111111111';
  other_id UUID := '22222222-2222-2222-2222-222222222222';
  booking_count INT;
BEGIN
  INSERT INTO auth.users (id, email, encrypted_password, email_confirmed_at, created_at, updated_at)
  VALUES
    (owner_id, 'owner@test.local', crypt('password', gen_salt('bf')), now(), now(), now()),
    (other_id, 'other@test.local', crypt('password', gen_salt('bf')), now(), now(), now())
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO tenants (name) VALUES ('Tenant One') RETURNING id INTO t1;
  INSERT INTO tenants (name) VALUES ('Tenant Two') RETURNING id INTO t2;

  INSERT INTO tenant_members (tenant_id, auth_user_id, role)
  VALUES (t1, owner_id, 'owner');

  INSERT INTO staff (tenant_id, name) VALUES (t1, 'Stylist One') RETURNING id INTO st1;
  INSERT INTO services (tenant_id, name, duration_minutes) VALUES (t1, 'Cut', 60) RETURNING id INTO svc1;

  INSERT INTO staff (tenant_id, name) VALUES (t2, 'Stylist Two') RETURNING id INTO s2;
  INSERT INTO services (tenant_id, name, duration_minutes) VALUES (t2, 'Cut', 60) RETURNING id INTO svc2;

  INSERT INTO bookings (tenant_id, service_id, staff_id, start_time, end_time, status)
  VALUES (t1, svc1, st1, '2026-08-10 18:00:00+00', '2026-08-10 19:00:00+00', 'confirmed');

  BEGIN
    INSERT INTO bookings (tenant_id, service_id, staff_id, start_time, end_time, status)
    VALUES (t1, svc1, st1, '2026-08-10 18:30:00+00', '2026-08-10 19:30:00+00', 'held');
    RAISE EXCEPTION 'expected exclusion constraint violation for overlapping held booking';
  EXCEPTION
    WHEN exclusion_violation THEN
      RAISE NOTICE 'PASS: overlapping held booking rejected';
  END;

  INSERT INTO bookings (tenant_id, service_id, staff_id, start_time, end_time, status)
  VALUES (t1, svc1, st1, '2026-08-10 18:30:00+00', '2026-08-10 19:30:00+00', 'cancelled');
  RAISE NOTICE 'PASS: overlapping cancelled booking allowed';

  INSERT INTO bookings (tenant_id, service_id, staff_id, start_time, end_time, status)
  VALUES (t2, svc2, s2, '2026-08-11 18:00:00+00', '2026-08-11 19:00:00+00', 'confirmed');

  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', owner_id::text)::text,
    true
  );

  SELECT count(*) INTO booking_count FROM bookings;
  IF booking_count <> 2 THEN
    RAISE EXCEPTION 'RLS fail: owner should see 2 bookings in tenant one (got %)', booking_count;
  END IF;
  RAISE NOTICE 'PASS: owner sees tenant-one bookings only (% rows)', booking_count;

  BEGIN
    INSERT INTO tenants (name) VALUES ('RLS blocked');
    RAISE EXCEPTION 'expected RLS to block tenants INSERT';
  EXCEPTION
    WHEN insufficient_privilege OR check_violation OR OTHERS THEN
      IF SQLERRM NOT ILIKE '%row-level security%' AND SQLERRM NOT ILIKE '%permission denied%' THEN
        RAISE;
      END IF;
      RAISE NOTICE 'PASS: tenants INSERT blocked for authenticated client';
  END;
END $$;
