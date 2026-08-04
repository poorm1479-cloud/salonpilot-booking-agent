ALTER TABLE tenants
  ADD COLUMN transfer_phone_number TEXT;

COMMENT ON COLUMN tenants.transfer_phone_number IS
  'Staff phone for TRANSFERRED stage; null falls back to apology message';

COMMENT ON COLUMN conversations.external_id IS
  'Channel-specific external key (e.g. Twilio CallSid for voice)';
