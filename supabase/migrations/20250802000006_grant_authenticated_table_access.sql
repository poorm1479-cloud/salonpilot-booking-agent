-- Local/cloud Supabase may not auto-grant new public tables to API roles.
GRANT SELECT, INSERT, UPDATE ON TABLE
  public.tenants,
  public.tenant_members,
  public.tenant_invites,
  public.staff,
  public.services,
  public.customers,
  public.bookings,
  public.conversations,
  public.messages
TO authenticated;
