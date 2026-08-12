-- Speed up dashboard boot (membership by auth user) and booking range queries.
CREATE INDEX IF NOT EXISTS tenant_members_auth_user_id_idx
  ON public.tenant_members (auth_user_id);

CREATE INDEX IF NOT EXISTS bookings_tenant_id_start_time_idx
  ON public.bookings (tenant_id, start_time);
