-- Preserve non-tile fields across a round trip through a folder.
ALTER TABLE folder_items
    ADD COLUMN sub TEXT,
    ADD COLUMN title TEXT,
    ADD COLUMN cta TEXT,
    ADD COLUMN size TEXT NOT NULL DEFAULT 'sq'
      CHECK (size IN ('sq','pill-size','circle-size','lg','lg-4','lg-9')),
    ADD COLUMN font_size TEXT NOT NULL DEFAULT 'md' CHECK (font_size IN ('sm','md','lg')),
    ADD COLUMN text_align TEXT NOT NULL DEFAULT 'center' CHECK (text_align IN ('left','center','right')),
    ADD COLUMN iframe_preview BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- A single, short-lived inverse patch per actor. Never store widget contents.
CREATE TABLE layout_undo (
    actor_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    undo_id UUID NOT NULL,
    group_ids UUID[] NOT NULL,
    inverse JSONB NOT NULL,
    after_hash TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX layout_undo_expiry ON layout_undo(expires_at);
