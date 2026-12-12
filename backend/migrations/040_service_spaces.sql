-- A space is an ordered selection. Membership never grants service access.
CREATE TABLE service_spaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 48),
  revision int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX service_space_name ON service_spaces(owner_id,lower(name));
CREATE TABLE service_space_items (
  space_id uuid NOT NULL REFERENCES service_spaces(id) ON DELETE CASCADE,
  service_id uuid NOT NULL REFERENCES service_entries(id) ON DELETE CASCADE,
  position int NOT NULL,
  PRIMARY KEY(space_id,service_id)
);
CREATE INDEX service_space_reverse ON service_space_items(service_id);
CREATE TABLE service_space_readers (
  space_id uuid NOT NULL REFERENCES service_spaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(space_id,user_id)
);
CREATE INDEX service_space_inbox ON service_space_readers(user_id);
