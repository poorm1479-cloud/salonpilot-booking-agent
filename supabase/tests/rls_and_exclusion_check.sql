-- Manual verification for RLS tenant isolation and booking exclusion constraint.
-- Run against local Supabase (supabase start && supabase db reset) or a dev project.
--
-- Part A — exclusion constraint (run as postgres / service role, RLS bypassed):
--
-- 1. Seed minimal rows (adjust UUIDs or use gen_random_uuid() in inserts).
-- 2. Insert two overlapping held/confirmed bookings for the same staff_id → must fail.
-- 3. Insert overlapping booking with status cancelled → must succeed.

-- Example skeleton (fill IDs from your seed):
/*
INSERT INTO tenants (name) VALUES ('Test Salon') RETURNING id;
-- ... staff, service, then:
INSERT INTO bookings (tenant_id, service_id, staff_id, start_time, end_time, status)
VALUES ($tenant, $service, $staff, '2026-08-10 10:00:00+00', '2026-08-10 11:00:00+00', 'confirmed');

INSERT INTO bookings (tenant_id, service_id, staff_id, start_time, end_time, status)
VALUES ($tenant, $service, $staff, '2026-08-10 10:30:00+00', '2026-08-10 11:30:00+00', 'held');
-- expect: ERROR duplicate key / exclusion constraint violation

INSERT INTO bookings (tenant_id, service_id, staff_id, start_time, end_time, status)
VALUES ($tenant, $service, $staff, '2026-08-10 10:30:00+00', '2026-08-10 11:30:00+00', 'cancelled');
-- expect: success
*/

-- Part B — RLS (authenticated role + JWT claims):
--
-- 1. Create two tenants with bookings via service role.
-- 2. Create auth.users (or use Supabase Auth signup) and tenant_members for tenant A only.
-- 3. As authenticated user A:
--    SET request.jwt.claim.sub = '<user_a_uuid>';
--    SET ROLE authenticated;
--    SELECT * FROM bookings;  -- only tenant A rows
-- 4. Confirm INSERT INTO tenants (...) fails (no INSERT policy on tenants):
--    INSERT INTO tenants (name) VALUES ('Hacked');  -- permission denied / RLS violation
--
-- With supabase-js / PostgREST, use the anon key + user JWT instead of SET ROLE.
-- tenants INSERT: expect 403 / new row blocked by RLS when using authenticated role.
