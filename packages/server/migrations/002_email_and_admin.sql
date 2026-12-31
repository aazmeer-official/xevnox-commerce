ALTER TABLE stores ADD COLUMN storefront_url text;
ALTER TABLE customers ADD COLUMN email_verified_at timestamptz;
CREATE TABLE auth_tokens (
  token_hash text PRIMARY KEY, store_id text NOT NULL, customer_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('reset','verify')), expires_at timestamptz NOT NULL, used_at timestamptz,
  FOREIGN KEY (store_id, customer_id) REFERENCES customers (store_id, id) ON DELETE CASCADE
);
CREATE TABLE emails (
  id bigserial PRIMARY KEY, store_id text NOT NULL REFERENCES stores, recipient text NOT NULL, template text NOT NULL,
  data jsonb NOT NULL, dedupe_key text NOT NULL, status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed')),
  attempts int NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL DEFAULT now(), UNIQUE (store_id, dedupe_key)
);
CREATE INDEX emails_due ON emails (next_attempt_at) WHERE status = 'queued';
CREATE TABLE admin_users (
  id text PRIMARY KEY, store_id text NOT NULL REFERENCES stores, email text NOT NULL, password_hash text NOT NULL,
  UNIQUE (email), UNIQUE (store_id, id)
);
CREATE TABLE admin_sessions (
  token_hash text PRIMARY KEY, store_id text NOT NULL, admin_id text NOT NULL, expires_at timestamptz NOT NULL,
  FOREIGN KEY (store_id, admin_id) REFERENCES admin_users (store_id, id) ON DELETE CASCADE
);
