-- Keep existing tokens valid. Only their owner may list or consume them.
ALTER TABLE layout_undo
    DROP CONSTRAINT layout_undo_pkey,
    ADD PRIMARY KEY (undo_id),
    ADD COLUMN created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    ADD COLUMN operation text NOT NULL DEFAULT 'drop';
CREATE INDEX layout_undo_history ON layout_undo(actor_id, created_at DESC, undo_id);
