ALTER TABLE tenants
  ADD COLUMN twilio_phone_number TEXT;

ALTER TABLE tenants
  ADD CONSTRAINT tenants_twilio_phone_number_key UNIQUE (twilio_phone_number);

ALTER TABLE conversations
  ADD COLUMN external_id TEXT;

CREATE INDEX conversations_tenant_channel_external_id_idx
  ON conversations (tenant_id, channel, external_id);
