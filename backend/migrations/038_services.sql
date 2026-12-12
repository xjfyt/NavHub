-- Browser links never participate in backend probe scheduling. Target IDs
-- refer to deployer configuration only, with no endpoint or credentials here.
CREATE TABLE service_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    public_url TEXT NOT NULL,
    local_url TEXT NOT NULL,
    shared BOOLEAN NOT NULL,
    share_local BOOLEAN NOT NULL,
    maintenance BOOLEAN NOT NULL,
    public_target TEXT NOT NULL,
    local_target TEXT NOT NULL,
    public_since TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    local_since TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    resumed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (NOT share_local OR shared)
);
CREATE INDEX service_entries_owner_idx ON service_entries(owner_id);
CREATE INDEX service_entries_shared_idx ON service_entries(created_at) WHERE shared;
CREATE INDEX service_entries_public_idx ON service_entries(public_target)
    WHERE NOT maintenance AND public_target <> '';
CREATE INDEX service_entries_local_idx ON service_entries(local_target)
    WHERE NOT maintenance AND local_target <> '';

-- One target may be reused by several services. A local pause must exclude
-- observations of the same target made on behalf of a different service.
CREATE TABLE service_pauses (
    service_id UUID NOT NULL REFERENCES service_entries(id) ON DELETE CASCADE,
    paused_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    resumed_at TIMESTAMPTZ,
    PRIMARY KEY (service_id, paused_at)
);

CREATE TABLE service_jobs (
    target_id TEXT PRIMARY KEY,
    due_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    requested_at TIMESTAMPTZ,
    started_at TIMESTAMPTZ,
    lease_until TIMESTAMPTZ NOT NULL DEFAULT '-infinity'
);

CREATE TABLE service_samples (
    target_id TEXT NOT NULL,
    checked_at TIMESTAMPTZ NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('up','slow','down','unknown')),
    latency_ms INT,
    http_status INT,
    cert_days INT,
    reason TEXT NOT NULL,
    metrics JSONB NOT NULL,
    PRIMARY KEY (target_id, checked_at)
);
CREATE INDEX service_samples_expiry_idx ON service_samples(checked_at);
