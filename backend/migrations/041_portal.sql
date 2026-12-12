-- Graphs are personal views and never published as part of a status page.
CREATE TABLE service_edges (
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    consumer UUID NOT NULL REFERENCES service_entries(id) ON DELETE CASCADE,
    provider UUID NOT NULL REFERENCES service_entries(id) ON DELETE CASCADE,
    CHECK(consumer <> provider),
    PRIMARY KEY(owner_id, consumer, provider)
);
CREATE INDEX service_edges_provider ON service_edges(provider);
CREATE INDEX service_edges_consumer ON service_edges(consumer);

CREATE TABLE service_portals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    revision UUID NOT NULL DEFAULT gen_random_uuid(),
    webhook BOOLEAN NOT NULL DEFAULT FALSE,
    due_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    delivered TEXT,
    pending TEXT,
    delivery_id UUID,
    failures INT NOT NULL DEFAULT 0,
    sent_at TIMESTAMPTZ
);
CREATE INDEX service_portals_due ON service_portals(due_at) WHERE webhook;
CREATE TABLE service_portal_items (
    page_id UUID NOT NULL REFERENCES service_portals(id) ON DELETE CASCADE,
    entry_id UUID NOT NULL REFERENCES service_entries(id) ON DELETE CASCADE,
    alias TEXT NOT NULL,
    sample_key TEXT NOT NULL,
    position SMALLINT NOT NULL,
    PRIMARY KEY(page_id,entry_id)
);
CREATE INDEX service_portal_items_entry ON service_portal_items(entry_id);

-- Re-sharing a service later must not silently make it public again.
CREATE FUNCTION discard_service_publications() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NOT NEW.shared OR NEW.public_target IS DISTINCT FROM OLD.public_target
       OR NEW.public_url IS DISTINCT FROM OLD.public_url THEN
        DELETE FROM service_portal_items WHERE entry_id=NEW.id;
    END IF;
    IF NOT NEW.shared THEN
        DELETE FROM service_edges WHERE (consumer=NEW.id OR provider=NEW.id) AND owner_id<>NEW.owner_id;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER service_visibility_changed AFTER UPDATE OF shared,public_url,public_target ON service_entries
    FOR EACH ROW EXECUTE FUNCTION discard_service_publications();

CREATE FUNCTION discard_downgraded_portals() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.role NOT IN ('admin','superadmin') OR (OLD.role='superadmin' AND NEW.role<>'superadmin') THEN
        DELETE FROM service_portals WHERE owner_id=NEW.id;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER portal_role_changed AFTER UPDATE OF role ON users
    FOR EACH ROW EXECUTE FUNCTION discard_downgraded_portals();
