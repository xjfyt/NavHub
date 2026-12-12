-- Outbound integrations stay disabled until their owner opts into a configured route.
-- Secrets and model responses are never persisted here.
CREATE TABLE automation_channels (
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('feishu','wecom','telegram','smtp')),
  binding bytea NOT NULL,
  enabled_since timestamptz NOT NULL DEFAULT now(),
  next_at timestamptz NOT NULL DEFAULT now(),
  lease uuid,
  failures integer NOT NULL DEFAULT 0,
  last_sent timestamptz,
  PRIMARY KEY(owner_id,kind)
);
CREATE TABLE automation_receipts (
  owner_id uuid NOT NULL,
  kind text NOT NULL,
  event_id uuid NOT NULL,
  phase text NOT NULL CHECK (phase IN ('open','urgent','resolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_id,kind,event_id,phase),
  FOREIGN KEY(owner_id,kind) REFERENCES automation_channels(owner_id,kind) ON DELETE CASCADE
);
CREATE INDEX automation_receipts_time ON automation_receipts(created_at);
CREATE TABLE automation_daily (
  owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  hour_utc smallint NOT NULL CHECK (hour_utc BETWEEN 0 AND 23),
  next_at timestamptz NOT NULL,
  last_sent timestamptz,
  last_summary text
);
-- One short-lived preview per owner. Only the reviewed, aggregate text goes out.
CREATE TABLE automation_reviews (
  owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  nonce uuid NOT NULL,
  binding bytea NOT NULL,
  prompt text NOT NULL,
  expires_at timestamptz NOT NULL,
  last_used timestamptz
);
