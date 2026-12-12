-- Record changes only. Failed refreshes never erase the last known good value.
CREATE TABLE resource_observations (
    resource_key TEXT PRIMARY KEY,
    checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_good TIMESTAMPTZ,
    current_value TEXT,
    changes JSONB NOT NULL DEFAULT '[]'
);
