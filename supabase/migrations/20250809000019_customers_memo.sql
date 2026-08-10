-- Free-text salon preferences / notes shown on the Clients dashboard.
ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS memo TEXT;
