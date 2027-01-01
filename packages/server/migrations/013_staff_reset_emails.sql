-- Staff who forgot their password get a link by email, like customers. The second step stays in force.
-- To take it back: drop the table and the three columns.
CREATE TABLE admin_reset_tokens (
  token_hash text PRIMARY KEY, store_id text NOT NULL, admin_id text NOT NULL, expires_at timestamptz NOT NULL,
  FOREIGN KEY (store_id, admin_id) REFERENCES admin_users (store_id, id) ON DELETE CASCADE
);
CREATE INDEX admin_reset_tokens_by_person ON admin_reset_tokens (admin_id);
-- So that the dashboard can say what happened to an email. Rows from before have no times.
ALTER TABLE emails ADD COLUMN created_at timestamptz, ADD COLUMN sent_at timestamptz, ADD COLUMN last_error text;
ALTER TABLE emails ALTER COLUMN created_at SET DEFAULT now();
CREATE INDEX emails_by_store ON emails (store_id, id DESC);
