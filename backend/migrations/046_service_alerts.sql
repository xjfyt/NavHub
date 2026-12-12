-- Nullable for legacy samples. Only the leaf certificate's expiry is stored.
ALTER TABLE service_samples ADD COLUMN cert_expires_at BIGINT;
ALTER TABLE fleet_events ADD COLUMN acknowledged_at TIMESTAMPTZ;
CREATE TABLE service_alerts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sample_key TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('down','certificate')),
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ,
    urgent BOOLEAN NOT NULL DEFAULT false,
    acknowledged_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX service_alert_open ON service_alerts(owner_id,sample_key,kind) WHERE ended_at IS NULL;
CREATE INDEX service_alert_time ON service_alerts(owner_id, started_at DESC);
