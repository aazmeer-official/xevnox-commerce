-- ---- Second factor for staff ----
-- Accounts stay as they are. On a live server, people with far-reaching rights set up an authenticator app when they next sign in.
-- To take it back: drop the table and the columns. Everybody then signs in with the password alone again.
ALTER TABLE admin_users ADD COLUMN totp_secret text;
-- Shown as a QR code but not yet confirmed with a code from the app.
ALTER TABLE admin_users ADD COLUMN totp_pending text;
ALTER TABLE admin_users ADD COLUMN totp_enabled_at timestamptz;
-- The time step of the last accepted code. Only later ones count, so a code works once.
ALTER TABLE admin_users ADD COLUMN totp_last_step bigint NOT NULL DEFAULT 0;
ALTER TABLE admin_users ADD CONSTRAINT admin_users_totp CHECK ((totp_enabled_at IS NULL) = (totp_secret IS NULL));

CREATE TABLE admin_recovery_codes (
  store_id text NOT NULL, admin_id text NOT NULL, code_hash text NOT NULL, used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (admin_id, code_hash), FOREIGN KEY (store_id, admin_id) REFERENCES admin_users (store_id, id) ON DELETE CASCADE
);

-- Whether this session was opened with a second factor, and when its owner last proved who they are.
ALTER TABLE admin_sessions ADD COLUMN mfa boolean NOT NULL DEFAULT false;
ALTER TABLE admin_sessions ADD COLUMN confirmed_at timestamptz NOT NULL DEFAULT 'epoch';
ALTER TABLE admin_sessions ALTER COLUMN confirmed_at SET DEFAULT now();
