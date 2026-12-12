-- Counters are never inferred from rates. The existing device row lock serializes updates.
ALTER TABLE fleet_samples ADD COLUMN probes JSONB
 CHECK (probes IS NULL OR jsonb_typeof(probes) = 'array');
CREATE TABLE fleet_traffic (
  device_id UUID NOT NULL REFERENCES fleet_devices(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  rx BIGINT NOT NULL CHECK (rx>=0),
  tx BIGINT NOT NULL CHECK (tx>=0),
  intervals INTEGER NOT NULL CHECK (intervals>0),
  PRIMARY KEY(device_id,day)
);
CREATE INDEX fleet_traffic_expiry ON fleet_traffic(day);
