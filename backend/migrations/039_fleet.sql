-- One revocable credential per host or backup job, never the plaintext token.
CREATE TABLE fleet_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('host','backup')),
  token_hash BYTEA NOT NULL UNIQUE,
  deadline_secs INTEGER NOT NULL CHECK (deadline_secs BETWEEN 60 AND 2678400),
  threshold INTEGER NOT NULL CHECK (threshold BETWEEN 1 AND 100),
  state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting','ok','overdue','failed','warning')),
  muted_until TIMESTAMPTZ,
  last_seen TIMESTAMPTZ,
  due_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX fleet_devices_owner ON fleet_devices(owner_id,created_at);
CREATE INDEX fleet_devices_due ON fleet_devices(due_at) WHERE state<>'overdue';

CREATE TABLE fleet_samples (
  device_id UUID NOT NULL REFERENCES fleet_devices(id) ON DELETE CASCADE,
  sampled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  cpu REAL NOT NULL CHECK(cpu BETWEEN 0 AND 100),
  memory REAL NOT NULL CHECK(memory BETWEEN 0 AND 100),
  disk REAL NOT NULL CHECK(disk BETWEEN 0 AND 100),
  PRIMARY KEY(device_id,sampled_at)
);
CREATE INDEX fleet_samples_expiry ON fleet_samples(sampled_at);
CREATE TABLE fleet_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id UUID NOT NULL REFERENCES fleet_devices(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ,
  state TEXT NOT NULL CHECK (state IN ('overdue','failed','warning')),
  muted BOOLEAN NOT NULL
);
CREATE UNIQUE INDEX fleet_open_event ON fleet_events(device_id) WHERE ended_at IS NULL;
CREATE INDEX fleet_event_order ON fleet_events(device_id,started_at DESC);
