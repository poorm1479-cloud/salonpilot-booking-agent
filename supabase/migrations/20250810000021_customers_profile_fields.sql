-- Richer client profile fields for the Clients dashboard.
ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS birthday DATE,
  ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS preferences TEXT[] NOT NULL DEFAULT '{}'::text[];

COMMENT ON COLUMN customers.email IS 'Optional client email for outreach / booking follow-up';
COMMENT ON COLUMN customers.birthday IS 'Optional birthday (date-only) for salon reminders';
COMMENT ON COLUMN customers.tags IS 'Manual tags such as vip, new, regular';
COMMENT ON COLUMN customers.preferences IS 'Short preference bullets shown on the client card / detail sheet';

-- Allow deleting a client without orphaning historical bookings/conversations.
DO $$
DECLARE
  booking_fk TEXT;
  conversation_fk TEXT;
BEGIN
  SELECT c.conname INTO booking_fk
  FROM pg_constraint c
  JOIN pg_attribute a
    ON a.attrelid = c.conrelid
   AND a.attnum = ANY (c.conkey)
  WHERE c.conrelid = 'public.bookings'::regclass
    AND c.contype = 'f'
    AND a.attname = 'customer_id'
  LIMIT 1;

  IF booking_fk IS NOT NULL THEN
    EXECUTE format('ALTER TABLE bookings DROP CONSTRAINT %I', booking_fk);
  END IF;

  ALTER TABLE bookings
    ADD CONSTRAINT bookings_customer_id_fkey
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL;

  SELECT c.conname INTO conversation_fk
  FROM pg_constraint c
  JOIN pg_attribute a
    ON a.attrelid = c.conrelid
   AND a.attnum = ANY (c.conkey)
  WHERE c.conrelid = 'public.conversations'::regclass
    AND c.contype = 'f'
    AND a.attname = 'customer_id'
  LIMIT 1;

  IF conversation_fk IS NOT NULL THEN
    EXECUTE format('ALTER TABLE conversations DROP CONSTRAINT %I', conversation_fk);
  END IF;

  ALTER TABLE conversations
    ADD CONSTRAINT conversations_customer_id_fkey
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL;
END $$;

DROP POLICY IF EXISTS customers_tenant_delete ON customers;
CREATE POLICY customers_tenant_delete ON customers
FOR DELETE USING (tenant_id IN (SELECT public.auth_user_tenant_ids()));
