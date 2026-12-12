-- One row per accepted backup report. Never infer counts from incident duration.
CREATE TABLE fleet_backup_runs (
    device_id UUID NOT NULL REFERENCES fleet_devices(id) ON DELETE CASCADE,
    sampled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    success BOOLEAN NOT NULL,
    PRIMARY KEY (device_id,sampled_at)
);
CREATE INDEX fleet_backup_expiry ON fleet_backup_runs(sampled_at);
