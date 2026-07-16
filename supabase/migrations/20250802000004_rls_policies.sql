-- NOTE: stylist-scoped RLS policies (staff sees only their own bookings/customers)
-- are intentionally deferred until multi-stylist tenants are supported.

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenants_tenant_select ON tenants
FOR SELECT USING (
  id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

CREATE POLICY tenants_tenant_update ON tenants
FOR UPDATE USING (
  id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

ALTER TABLE tenant_members ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_members_tenant_select ON tenant_members
FOR SELECT USING (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

CREATE POLICY tenant_members_tenant_insert ON tenant_members
FOR INSERT WITH CHECK (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

CREATE POLICY tenant_members_tenant_update ON tenant_members
FOR UPDATE USING (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

ALTER TABLE tenant_invites ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_invites_manager_select ON tenant_invites
FOR SELECT USING (
  tenant_id IN (
    SELECT tenant_id FROM tenant_members
    WHERE auth_user_id = auth.uid() AND role IN ('owner', 'manager')
  )
);

CREATE POLICY tenant_invites_manager_insert ON tenant_invites
FOR INSERT WITH CHECK (
  tenant_id IN (
    SELECT tenant_id FROM tenant_members
    WHERE auth_user_id = auth.uid() AND role IN ('owner', 'manager')
  )
);

CREATE POLICY tenant_invites_manager_update ON tenant_invites
FOR UPDATE USING (
  tenant_id IN (
    SELECT tenant_id FROM tenant_members
    WHERE auth_user_id = auth.uid() AND role IN ('owner', 'manager')
  )
);

ALTER TABLE staff ENABLE ROW LEVEL SECURITY;

CREATE POLICY staff_tenant_select ON staff
FOR SELECT USING (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

CREATE POLICY staff_tenant_insert ON staff
FOR INSERT WITH CHECK (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

CREATE POLICY staff_tenant_update ON staff
FOR UPDATE USING (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

ALTER TABLE services ENABLE ROW LEVEL SECURITY;

CREATE POLICY services_tenant_select ON services
FOR SELECT USING (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

CREATE POLICY services_tenant_insert ON services
FOR INSERT WITH CHECK (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

CREATE POLICY services_tenant_update ON services
FOR UPDATE USING (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;

CREATE POLICY customers_tenant_select ON customers
FOR SELECT USING (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

CREATE POLICY customers_tenant_insert ON customers
FOR INSERT WITH CHECK (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

CREATE POLICY customers_tenant_update ON customers
FOR UPDATE USING (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;

CREATE POLICY bookings_tenant_select ON bookings
FOR SELECT USING (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

CREATE POLICY bookings_tenant_insert ON bookings
FOR INSERT WITH CHECK (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

CREATE POLICY bookings_tenant_update ON bookings
FOR UPDATE USING (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;

CREATE POLICY conversations_tenant_select ON conversations
FOR SELECT USING (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

CREATE POLICY conversations_tenant_insert ON conversations
FOR INSERT WITH CHECK (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

CREATE POLICY conversations_tenant_update ON conversations
FOR UPDATE USING (
  tenant_id IN (SELECT tenant_id FROM tenant_members WHERE auth_user_id = auth.uid())
);

ALTER TABLE messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY messages_tenant_select ON messages
FOR SELECT USING (
  conversation_id IN (
    SELECT c.id FROM conversations c
    JOIN tenant_members tm ON tm.tenant_id = c.tenant_id
    WHERE tm.auth_user_id = auth.uid()
  )
);

CREATE POLICY messages_tenant_insert ON messages
FOR INSERT WITH CHECK (
  conversation_id IN (
    SELECT c.id FROM conversations c
    JOIN tenant_members tm ON tm.tenant_id = c.tenant_id
    WHERE tm.auth_user_id = auth.uid()
  )
);

CREATE POLICY messages_tenant_update ON messages
FOR UPDATE USING (
  conversation_id IN (
    SELECT c.id FROM conversations c
    JOIN tenant_members tm ON tm.tenant_id = c.tenant_id
    WHERE tm.auth_user_id = auth.uid()
  )
);
