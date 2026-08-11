-- Public-facing business profile fields for Settings → Business Info.
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS website TEXT,
  ADD COLUMN IF NOT EXISTS business_phone TEXT;

COMMENT ON COLUMN tenants.website IS 'Optional salon website or social URL shown in Settings Business Info';
COMMENT ON COLUMN tenants.business_phone IS 'Public business contact phone (distinct from Twilio inbound and voice transfer numbers)';

-- Show phones already collected in onboarding under the new Settings field.
UPDATE tenants
SET business_phone = transfer_phone_number
WHERE business_phone IS NULL
  AND transfer_phone_number IS NOT NULL;
