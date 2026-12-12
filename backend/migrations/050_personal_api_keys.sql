-- The secret is shown once. Only its digest can authenticate a request.
CREATE TABLE personal_api_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 64),
    prefix TEXT NOT NULL CHECK (prefix ~ '^nhk_[0-9a-f]{8}$'),
    key_hash BYTEA NOT NULL UNIQUE CHECK (octet_length(key_hash) = 32),
    scope TEXT NOT NULL CHECK (scope IN ('read', 'write')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL CHECK (expires_at > created_at),
    last_used_at TIMESTAMPTZ
);
CREATE INDEX personal_api_keys_owner ON personal_api_keys(owner_id, created_at DESC);

-- Invalidate old delegations atomically on identity or authority changes.
-- In particular, a promotion must never upgrade a previously issued key.
CREATE FUNCTION invalidate_personal_api_keys() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM personal_api_keys WHERE owner_id = NEW.id;
    RETURN NEW;
END;
$$;
CREATE TRIGGER personal_api_keys_user_change
    AFTER UPDATE OF role, password_hash, casdoor_id, must_change_password ON users
    FOR EACH ROW WHEN (
        OLD.role IS DISTINCT FROM NEW.role OR
        OLD.password_hash IS DISTINCT FROM NEW.password_hash OR
        OLD.casdoor_id IS DISTINCT FROM NEW.casdoor_id OR
        (NEW.must_change_password AND NOT OLD.must_change_password)
    ) EXECUTE FUNCTION invalidate_personal_api_keys();
