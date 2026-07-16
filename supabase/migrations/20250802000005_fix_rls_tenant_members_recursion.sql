-- Break RLS recursion: policies must not SELECT from tenant_members under RLS.
-- These SECURITY DEFINER helpers read memberships as the function owner (bypass RLS).

CREATE OR REPLACE FUNCTION public.auth_user_tenant_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT tenant_id
  FROM public.tenant_members
  WHERE auth_user_id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.auth_user_manager_tenant_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT tenant_id
  FROM public.tenant_members
  WHERE auth_user_id = auth.uid()
    AND role IN ('owner', 'manager');
$$;

REVOKE ALL ON FUNCTION public.auth_user_tenant_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_user_manager_tenant_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_user_tenant_ids() TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_user_manager_tenant_ids() TO authenticated;

DROP POLICY IF EXISTS tenants_tenant_select ON tenants;
DROP POLICY IF EXISTS tenants_tenant_update ON tenants;
DROP POLICY IF EXISTS tenant_members_tenant_select ON tenant_members;
DROP POLICY IF EXISTS tenant_members_tenant_insert ON tenant_members;
DROP POLICY IF EXISTS tenant_members_tenant_update ON tenant_members;
DROP POLICY IF EXISTS tenant_invites_manager_select ON tenant_invites;
DROP POLICY IF EXISTS tenant_invites_manager_insert ON tenant_invites;
DROP POLICY IF EXISTS tenant_invites_manager_update ON tenant_invites;
DROP POLICY IF EXISTS staff_tenant_select ON staff;
DROP POLICY IF EXISTS staff_tenant_insert ON staff;
DROP POLICY IF EXISTS staff_tenant_update ON staff;
DROP POLICY IF EXISTS services_tenant_select ON services;
DROP POLICY IF EXISTS services_tenant_insert ON services;
DROP POLICY IF EXISTS services_tenant_update ON services;
DROP POLICY IF EXISTS customers_tenant_select ON customers;
DROP POLICY IF EXISTS customers_tenant_insert ON customers;
DROP POLICY IF EXISTS customers_tenant_update ON customers;
DROP POLICY IF EXISTS bookings_tenant_select ON bookings;
DROP POLICY IF EXISTS bookings_tenant_insert ON bookings;
DROP POLICY IF EXISTS bookings_tenant_update ON bookings;
DROP POLICY IF EXISTS conversations_tenant_select ON conversations;
DROP POLICY IF EXISTS conversations_tenant_insert ON conversations;
DROP POLICY IF EXISTS conversations_tenant_update ON conversations;
DROP POLICY IF EXISTS messages_tenant_select ON messages;
DROP POLICY IF EXISTS messages_tenant_insert ON messages;
DROP POLICY IF EXISTS messages_tenant_update ON messages;

CREATE POLICY tenants_tenant_select ON tenants
FOR SELECT USING (id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY tenants_tenant_update ON tenants
FOR UPDATE USING (id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY tenant_members_tenant_select ON tenant_members
FOR SELECT USING (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY tenant_members_tenant_insert ON tenant_members
FOR INSERT WITH CHECK (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY tenant_members_tenant_update ON tenant_members
FOR UPDATE USING (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY tenant_invites_manager_select ON tenant_invites
FOR SELECT USING (tenant_id IN (SELECT public.auth_user_manager_tenant_ids()));

CREATE POLICY tenant_invites_manager_insert ON tenant_invites
FOR INSERT WITH CHECK (tenant_id IN (SELECT public.auth_user_manager_tenant_ids()));

CREATE POLICY tenant_invites_manager_update ON tenant_invites
FOR UPDATE USING (tenant_id IN (SELECT public.auth_user_manager_tenant_ids()));

CREATE POLICY staff_tenant_select ON staff
FOR SELECT USING (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY staff_tenant_insert ON staff
FOR INSERT WITH CHECK (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY staff_tenant_update ON staff
FOR UPDATE USING (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY services_tenant_select ON services
FOR SELECT USING (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY services_tenant_insert ON services
FOR INSERT WITH CHECK (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY services_tenant_update ON services
FOR UPDATE USING (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY customers_tenant_select ON customers
FOR SELECT USING (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY customers_tenant_insert ON customers
FOR INSERT WITH CHECK (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY customers_tenant_update ON customers
FOR UPDATE USING (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY bookings_tenant_select ON bookings
FOR SELECT USING (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY bookings_tenant_insert ON bookings
FOR INSERT WITH CHECK (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY bookings_tenant_update ON bookings
FOR UPDATE USING (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY conversations_tenant_select ON conversations
FOR SELECT USING (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY conversations_tenant_insert ON conversations
FOR INSERT WITH CHECK (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY conversations_tenant_update ON conversations
FOR UPDATE USING (tenant_id IN (SELECT public.auth_user_tenant_ids()));

CREATE POLICY messages_tenant_select ON messages
FOR SELECT USING (
  conversation_id IN (
    SELECT c.id FROM conversations c
    WHERE c.tenant_id IN (SELECT public.auth_user_tenant_ids())
  )
);

CREATE POLICY messages_tenant_insert ON messages
FOR INSERT WITH CHECK (
  conversation_id IN (
    SELECT c.id FROM conversations c
    WHERE c.tenant_id IN (SELECT public.auth_user_tenant_ids())
  )
);

CREATE POLICY messages_tenant_update ON messages
FOR UPDATE USING (
  conversation_id IN (
    SELECT c.id FROM conversations c
    WHERE c.tenant_id IN (SELECT public.auth_user_tenant_ids())
  )
);
