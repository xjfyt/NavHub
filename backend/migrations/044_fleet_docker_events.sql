-- The latest report may omit Docker entirely. Preserve the bounded comparison
-- baseline separately without displaying old measurements as current data.
ALTER TABLE fleet_devices ADD COLUMN docker_baseline JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(docker_baseline) = 'object');
ALTER TABLE fleet_events
    ADD COLUMN containers TEXT[] NOT NULL DEFAULT '{}',
    DROP CONSTRAINT fleet_events_state_check,
    ADD CONSTRAINT fleet_events_state_check CHECK (state IN
        ('overdue','failed','warning','docker_unhealthy','docker_restart'));
-- Keep a single host/backup incident, plus one independently recovering
-- incident for each Docker category. Existing rows remain in the host category.
DROP INDEX fleet_open_event;
CREATE UNIQUE INDEX fleet_open_event ON fleet_events(device_id)
    WHERE ended_at IS NULL AND state IN ('overdue','failed','warning');
CREATE UNIQUE INDEX fleet_open_docker_event ON fleet_events(device_id,state)
    WHERE ended_at IS NULL AND state IN ('docker_unhealthy','docker_restart');
