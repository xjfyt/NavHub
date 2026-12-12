-- Keep one bounded Docker snapshot per device. Existing samples have no known rates.
ALTER TABLE fleet_devices ADD COLUMN stats JSONB NOT NULL DEFAULT '{}'::jsonb
  CHECK (jsonb_typeof(stats) = 'object');
ALTER TABLE fleet_samples
  ADD COLUMN rx_bps DOUBLE PRECISION,
  ADD COLUMN tx_bps DOUBLE PRECISION;
