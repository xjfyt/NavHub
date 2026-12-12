ALTER TABLE fleet_events
    ADD COLUMN drives TEXT[] NOT NULL DEFAULT '{}',
    DROP CONSTRAINT fleet_events_state_check,
    ADD CONSTRAINT fleet_events_state_check CHECK (state IN
      ('overdue','failed','warning','docker_unhealthy','docker_restart','disk_health'));
CREATE UNIQUE INDEX fleet_open_disk_event ON fleet_events(device_id)
    WHERE ended_at IS NULL AND state='disk_health';
