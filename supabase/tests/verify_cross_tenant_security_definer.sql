-- Cross-tenant + SECURITY DEFINER helper checks (run after db reset).
-- Usage: supabase db query --local -f supabase/tests/verify_cross_tenant_security_definer.sql

DO $$
DECLARE
  t1 UUID;
  t2 UUID;
  st1 UUID;
  st2 UUID;
  svc1 UUID;
  svc2 UUID;
  b1 UUID;
  b2 UUID;
  -- IDs must differ from verify_exclusion_and_rls.sql (1111… / 2222…) to avoid stale memberships.
  user_a UUID := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  user_b UUID := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  uid UUID;
  tenant_count INT;
  booking_count INT;
  cross_count INT;
  helper_rows INT;
BEGIN
  INSERT INTO auth.users (id, email, encrypted_password, email_confirmed_at, created_at, updated_at)
  VALUES
    (user_a, 'user-a@test.local', crypt('password', gen_salt('bf')), now(), now(), now()),
    (user_b, 'user-b@test.local', crypt('password', gen_salt('bf')), now(), now(), now())
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO tenants (name) VALUES ('Tenant A') RETURNING id INTO t1;
  INSERT INTO tenants (name) VALUES ('Tenant B') RETURNING id INTO t2;

  INSERT INTO tenant_members (tenant_id, auth_user_id, role) VALUES
    (t1, user_a, 'owner'),
    (t2, user_b, 'owner');

  INSERT INTO staff (tenant_id, name) VALUES (t1, 'Stylist A') RETURNING id INTO st1;
  INSERT INTO services (tenant_id, name, duration_minutes) VALUES (t1, 'Cut A', 60) RETURNING id INTO svc1;
  INSERT INTO staff (tenant_id, name) VALUES (t2, 'Stylist B') RETURNING id INTO st2;
  INSERT INTO services (tenant_id, name, duration_minutes) VALUES (t2, 'Cut B', 60) RETURNING id INTO svc2;

  INSERT INTO bookings (tenant_id, service_id, staff_id, start_time, end_time, status)
  VALUES (t1, svc1, st1, '2026-09-01 10:00:00+00', '2026-09-01 11:00:00+00', 'confirmed')
  RETURNING id INTO b1;

  INSERT INTO bookings (tenant_id, service_id, staff_id, start_time, end_time, status)
  VALUES (t2, svc2, st2, '2026-09-02 10:00:00+00', '2026-09-02 11:00:00+00', 'confirmed')
  RETURNING id INTO b2;

  PERFORM set_config('role', 'authenticated', true);

  -- User A
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', user_a::text, 'role', 'authenticated')::text,
    true
  );
  SELECT auth.uid() INTO uid;
  IF uid IS DISTINCT FROM user_a THEN
    RAISE EXCEPTION 'auth.uid() mismatch for user A: got % expected %', uid, user_a;
  END IF;
  RAISE NOTICE 'PASS: auth.uid() matches JWT sub for user A';

  SELECT count(*) INTO helper_rows FROM auth_user_tenant_ids();
  IF helper_rows <> 1 THEN
    RAISE EXCEPTION 'auth_user_tenant_ids() for A: expected 1 row, got %', helper_rows;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth_user_tenant_ids() x WHERE x = t1) THEN
    RAISE EXCEPTION 'auth_user_tenant_ids() for A must include tenant A only';
  END IF;
  IF EXISTS (SELECT 1 FROM auth_user_tenant_ids() x WHERE x = t2) THEN
    RAISE EXCEPTION 'auth_user_tenant_ids() for A must NOT include tenant B';
  END IF;
  RAISE NOTICE 'PASS: auth_user_tenant_ids() scoped to tenant A for user A';

  SELECT count(*) INTO booking_count FROM bookings;
  IF booking_count <> 1 THEN
    RAISE EXCEPTION 'User A bookings: expected 1, got %', booking_count;
  END IF;
  SELECT count(*) INTO cross_count FROM bookings WHERE tenant_id = t2;
  IF cross_count <> 0 THEN
    RAISE EXCEPTION 'User A must not see tenant B bookings (got %)', cross_count;
  END IF;
  SELECT count(*) INTO cross_count FROM tenants WHERE id = t2;
  IF cross_count <> 0 THEN
    RAISE EXCEPTION 'User A must not see tenant B row in tenants';
  END IF;
  RAISE NOTICE 'PASS: User A cannot read tenant B bookings or tenants';

  -- User B
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', user_b::text, 'role', 'authenticated')::text,
    true
  );
  SELECT auth.uid() INTO uid;
  IF uid IS DISTINCT FROM user_b THEN
    RAISE EXCEPTION 'auth.uid() mismatch for user B: got % expected %', uid, user_b;
  END IF;

  SELECT count(*) INTO helper_rows FROM auth_user_tenant_ids();
  IF helper_rows <> 1 OR NOT EXISTS (SELECT 1 FROM auth_user_tenant_ids() x WHERE x = t2) THEN
    RAISE EXCEPTION 'auth_user_tenant_ids() for B must be tenant B only';
  END IF;
  IF EXISTS (SELECT 1 FROM auth_user_tenant_ids() x WHERE x = t1) THEN
    RAISE EXCEPTION 'auth_user_tenant_ids() for B must NOT include tenant A';
  END IF;
  RAISE NOTICE 'PASS: auth_user_tenant_ids() scoped to tenant B for user B';

  SELECT count(*) INTO booking_count FROM bookings;
  IF booking_count <> 1 THEN
    RAISE EXCEPTION 'User B bookings: expected 1, got %', booking_count;
  END IF;
  SELECT count(*) INTO cross_count FROM bookings WHERE tenant_id = t1;
  IF cross_count <> 0 THEN
    RAISE EXCEPTION 'User B must not see tenant A bookings';
  END IF;
  SELECT count(*) INTO cross_count FROM tenants WHERE id = t1;
  IF cross_count <> 0 THEN
    RAISE EXCEPTION 'User B must not see tenant A in tenants';
  END IF;
  RAISE NOTICE 'PASS: User B cannot read tenant A bookings or tenants';

  -- User B must not update tenant A booking by id
  UPDATE bookings SET status = 'cancelled' WHERE id = b1;
  GET DIAGNOSTICS cross_count = ROW_COUNT;
  IF cross_count <> 0 THEN
    RAISE EXCEPTION 'User B must not update tenant A booking (row_count=%)', cross_count;
  END IF;
  RAISE NOTICE 'PASS: User B cannot UPDATE tenant A booking';

  RAISE NOTICE 'ALL CROSS-TENANT SECURITY DEFINER CHECKS PASSED';
END $$;
