-- For whoever runs many stores for other people. Empty and without effect for everybody else: a store without an account has no plan and no limits.
-- To take it back: drop the new columns of stores and store_usage, then the five tables.
CREATE TABLE platform_plans (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9-]{1,40}$'), name text NOT NULL, price bigint NOT NULL CHECK (price >= 0), currency text NOT NULL CHECK (currency ~ '^[a-z]{3}$'),
  trial_days int NOT NULL DEFAULT 0 CHECK (trial_days BETWEEN 0 AND 365),
  -- stores, products, staff, requests, uploadBytes. What is missing has no limit.
  limits jsonb NOT NULL DEFAULT '{}', active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE platform_accounts (
  id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE platform_subscriptions (
  id text PRIMARY KEY, account_id text NOT NULL REFERENCES platform_accounts, plan_id text NOT NULL REFERENCES platform_plans,
  status text NOT NULL CHECK (status IN ('trialing','active','past_due','cancelled')),
  -- Months are counted from the anchor, so 31 January is followed by 28 February and then by 31 March.
  anchor timestamptz NOT NULL, months int NOT NULL DEFAULT 0, period_start timestamptz NOT NULL, period_end timestamptz NOT NULL,
  cancel_at_period_end boolean NOT NULL DEFAULT false, ended_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end > period_start), CHECK ((status = 'cancelled') = (ended_at IS NOT NULL)), UNIQUE (account_id, id)
);
CREATE UNIQUE INDEX platform_one_subscription ON platform_subscriptions (account_id) WHERE status <> 'cancelled';
CREATE INDEX platform_subscriptions_due ON platform_subscriptions (period_end) WHERE status <> 'cancelled';
CREATE TABLE platform_invoices (
  id text PRIMARY KEY, number bigint GENERATED ALWAYS AS IDENTITY UNIQUE, account_id text NOT NULL, subscription_id text NOT NULL,
  plan_name text NOT NULL, amount bigint NOT NULL CHECK (amount > 0), currency text NOT NULL, period_start timestamptz NOT NULL, period_end timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','paid','void')), due_at timestamptz NOT NULL, settled_at timestamptz, reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'open') = (settled_at IS NULL)),
  -- However often the job runs, and on however many servers: one invoice per month.
  UNIQUE (subscription_id, period_start),
  FOREIGN KEY (account_id, subscription_id) REFERENCES platform_subscriptions (account_id, id)
);
CREATE INDEX platform_invoices_open ON platform_invoices (due_at) WHERE status = 'open';
CREATE TABLE platform_log (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, action text NOT NULL, target text NOT NULL, data jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());

ALTER TABLE stores ADD COLUMN account_id text REFERENCES platform_accounts,
  -- Why a store is suspended. Only what was suspended for a missing payment comes back by itself when the money arrives.
  ADD COLUMN suspended_for text CHECK (suspended_for IN ('operator','payment','ended'));
CREATE INDEX stores_by_account ON stores (account_id) WHERE account_id IS NOT NULL;
UPDATE stores SET suspended_for = 'operator' WHERE status = 'suspended';
ALTER TABLE store_usage ADD COLUMN upload_bytes bigint NOT NULL DEFAULT 0;
