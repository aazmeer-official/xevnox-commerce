-- ---- One order, several payments ----
-- Each row of payments pays one part of a checkout: gift cards, and at most one provider payment in progress.
-- payments.order_id says which order a payment went to. A succeeded payment without an order is surplus and gets refunded.
ALTER TABLE payments ADD COLUMN order_id text;
ALTER TABLE payments ADD CONSTRAINT payments_order FOREIGN KEY (store_id, order_id) REFERENCES orders (store_id, id);
UPDATE payments p SET order_id = o.id FROM orders o WHERE o.payment_id = p.id AND o.store_id = p.store_id AND o.checkout_id = p.checkout_id;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM orders o WHERE NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id)) THEN
    RAISE EXCEPTION 'An order has a payment from another checkout. Nothing was changed; look at orders.payment_id before migrating.';
  END IF;
END $$;
ALTER TABLE orders DROP COLUMN payment_id;
CREATE INDEX payments_by_order ON payments (store_id, order_id) WHERE order_id IS NOT NULL;
CREATE INDEX payments_by_checkout ON payments (checkout_id);
CREATE INDEX payments_by_date ON payments (store_id, created_at DESC);

ALTER TABLE payments ADD COLUMN data jsonb NOT NULL DEFAULT '{}';
ALTER TABLE payments ADD COLUMN failure text;
ALTER TABLE payments ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
-- When the worker next asks the provider about an unfinished payment. Covers lost webhooks and crashes.
ALTER TABLE payments ADD COLUMN next_check_at timestamptz NOT NULL DEFAULT now() + interval '1 minute';
ALTER TABLE payments ADD COLUMN dispute_status text CHECK (dispute_status IN ('open','won','lost'));
ALTER TABLE payments DROP CONSTRAINT payments_status_check;
ALTER TABLE payments ADD CONSTRAINT payments_status_check CHECK (status IN ('pending','authorized','succeeded','failed','cancelled'));
ALTER TABLE payments ADD CONSTRAINT payments_amount_check CHECK (amount >= 0);
-- Two payments of one checkout may both succeed (the customer paid twice). That must be recorded to be refunded, so only "pending" is unique.
DROP INDEX one_live_payment_per_checkout;
CREATE INDEX payments_pending ON payments (next_check_at) WHERE status = 'pending';
-- Money without an order: paid twice, or paid after the goods were sold to somebody else. The worker sends it back.
CREATE INDEX payments_surplus ON payments (next_check_at) WHERE status = 'succeeded' AND order_id IS NULL;

-- ---- Refunds ----
-- One refund request can be split over several payments. The parts share group_key.
ALTER TABLE refunds ADD COLUMN group_key text;
UPDATE refunds SET group_key = idempotency_key;
ALTER TABLE refunds ALTER COLUMN group_key SET NOT NULL;
ALTER TABLE refunds ADD COLUMN kind text NOT NULL DEFAULT 'refund' CHECK (kind IN ('refund','chargeback'));
ALTER TABLE refunds ADD COLUMN reason text;
ALTER TABLE refunds ADD COLUMN actor text NOT NULL DEFAULT 'system';
ALTER TABLE refunds ADD COLUMN failure text;
ALTER TABLE refunds ADD COLUMN settled_at timestamptz;
ALTER TABLE refunds ADD COLUMN next_check_at timestamptz NOT NULL DEFAULT now() + interval '1 minute';
UPDATE refunds SET settled_at = created_at WHERE status <> 'pending';
CREATE INDEX refunds_group ON refunds (store_id, group_key);
CREATE INDEX refunds_by_payment ON refunds (payment_id);
CREATE INDEX refunds_pending ON refunds (next_check_at) WHERE status = 'pending';
ALTER TABLE orders ADD COLUMN cancel_from text;
UPDATE orders SET cancel_from = 'confirmed' WHERE status = 'cancelling';

-- ---- Inbox: every provider message is stored before it is acted on ----
-- The primary key makes a repeated event harmless. An unfinished one is picked up again by the worker, also after a crash.
CREATE TABLE payment_events (
  provider text NOT NULL, event_id text NOT NULL, event jsonb NOT NULL,
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','processed','ignored','failed')),
  attempts int NOT NULL DEFAULT 0, duplicates int NOT NULL DEFAULT 0, last_error text, payment_id text, store_id text REFERENCES stores,
  received_at timestamptz NOT NULL DEFAULT now(), next_attempt_at timestamptz NOT NULL DEFAULT now(), processed_at timestamptz,
  PRIMARY KEY (provider, event_id)
);
CREATE INDEX payment_events_due ON payment_events (next_attempt_at) WHERE status = 'received';
CREATE INDEX payment_events_store ON payment_events (store_id, received_at DESC);

-- ---- Money that people confirm by hand: bank transfers in, and refunds for providers without a refund API ----
CREATE TABLE manual_transfers (
  ref text PRIMARY KEY, store_id text NOT NULL REFERENCES stores, direction text NOT NULL CHECK (direction IN ('in','out')),
  amount bigint NOT NULL CHECK (amount > 0), currency text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed','cancelled')),
  bank_reference text, note text, decided_by text, decided_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  -- The same bank transfer cannot confirm two payments.
  UNIQUE (store_id, direction, bank_reference)
);
CREATE INDEX manual_transfers_open ON manual_transfers (store_id, created_at) WHERE status = 'pending';

-- The simulated provider now keeps its own refunds, like a real one.
ALTER TABLE mock_intents ADD COLUMN reference text;
ALTER TABLE mock_intents ADD COLUMN store_id text;
ALTER TABLE mock_intents ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE mock_refunds (
  ref text PRIMARY KEY, intent_ref text NOT NULL, idempotency_key text NOT NULL UNIQUE, amount bigint NOT NULL, status text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
-- Refunds made before the simulated provider kept a list, so that reconciliation does not report them as missing.
INSERT INTO mock_refunds (ref, intent_ref, idempotency_key, amount, status, created_at)
  SELECT r.provider_ref, p.provider_ref, r.id, r.amount, r.status, r.created_at FROM refunds r JOIN payments p ON p.id = r.payment_id
  WHERE p.provider = 'mock' AND r.provider_ref IS NOT NULL;
UPDATE mock_intents m SET reference = p.id, store_id = p.store_id, created_at = p.created_at FROM payments p WHERE p.provider = 'mock' AND p.provider_ref = m.ref;

-- ---- Gift cards ----
-- The ledger is the truth. gift_cards.balance is its running total, and only the trigger below can change it.
CREATE TABLE gift_cards (
  id text PRIMARY KEY, store_id text NOT NULL REFERENCES stores,
  code_hash text NOT NULL, code_hint text NOT NULL, currency text NOT NULL,
  initial_amount bigint NOT NULL CHECK (initial_amount > 0), balance bigint NOT NULL DEFAULT 0 CHECK (balance >= 0),
  status text NOT NULL CHECK (status IN ('inactive','active','disabled','cancelled')),
  expires_at timestamptz, customer_id text, recipient_email text, recipient_name text, message text, note text,
  source text NOT NULL DEFAULT 'staff' CHECK (source IN ('staff','order','refund')), source_order_id text,
  created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), activated_at timestamptz,
  UNIQUE (store_id, code_hash), UNIQUE (store_id, id),
  FOREIGN KEY (store_id, customer_id) REFERENCES customers (store_id, id) ON DELETE SET NULL (customer_id),
  FOREIGN KEY (store_id, source_order_id) REFERENCES orders (store_id, id)
);
CREATE INDEX gift_cards_list ON gift_cards (store_id, created_at DESC);
CREATE INDEX gift_cards_customer ON gift_cards (store_id, customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX gift_cards_order ON gift_cards (source_order_id) WHERE source_order_id IS NOT NULL;

CREATE TABLE gift_card_entries (
  id bigserial PRIMARY KEY, store_id text NOT NULL, gift_card_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('issue','hold','release','capture','refund','adjust','void')),
  amount bigint NOT NULL, balance_after bigint NOT NULL,
  payment_id text, reference text NOT NULL, actor text NOT NULL, note text, created_at timestamptz NOT NULL DEFAULT now(),
  -- The same operation cannot be booked twice.
  UNIQUE (gift_card_id, reference),
  FOREIGN KEY (store_id, gift_card_id) REFERENCES gift_cards (store_id, id),
  FOREIGN KEY (store_id, payment_id) REFERENCES payments (store_id, id)
);
CREATE INDEX gift_card_entries_card ON gift_card_entries (gift_card_id, id);

CREATE FUNCTION book_gift_card_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('xevnox.gift_card_entry', 'on', true);
  -- One atomic statement. The CHECK on balance refuses an overdraft, whatever the application believed the balance to be.
  UPDATE gift_cards SET balance = balance + NEW.amount WHERE id = NEW.gift_card_id AND store_id = NEW.store_id RETURNING balance INTO NEW.balance_after;
  PERFORM set_config('xevnox.gift_card_entry', 'off', true);
  IF NEW.balance_after IS NULL THEN RAISE EXCEPTION 'Gift card % does not exist in this store', NEW.gift_card_id; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER gift_card_entry_booked BEFORE INSERT ON gift_card_entries FOR EACH ROW EXECUTE FUNCTION book_gift_card_entry();

CREATE FUNCTION protect_gift_card_balance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.balance <> OLD.balance AND COALESCE(current_setting('xevnox.gift_card_entry', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'A gift card balance changes only through gift_card_entries';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER gift_card_balance_protected BEFORE UPDATE OF balance ON gift_cards FOR EACH ROW EXECUTE FUNCTION protect_gift_card_balance();

CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER gift_card_entries_append_only BEFORE UPDATE OR DELETE ON gift_card_entries FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION refuse_change();

ALTER TABLE payments ADD COLUMN gift_card_id text;
ALTER TABLE payments ADD CONSTRAINT payments_gift_card FOREIGN KEY (store_id, gift_card_id) REFERENCES gift_cards (store_id, id);
ALTER TABLE payments ADD CONSTRAINT payments_gift_card_provider CHECK ((provider = 'gift_card') = (gift_card_id IS NOT NULL));
CREATE UNIQUE INDEX one_pending_provider_payment ON payments (checkout_id) WHERE status = 'pending';
CREATE UNIQUE INDEX one_payment_per_gift_card ON payments (checkout_id, gift_card_id) WHERE gift_card_id IS NOT NULL;

-- ---- Reconciliation: our records compared with the provider's ----
CREATE TABLE reconciliation_runs (
  id text PRIMARY KEY, store_id text NOT NULL REFERENCES stores, provider text NOT NULL,
  range_from timestamptz NOT NULL, range_to timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','completed','failed')),
  payments_checked int NOT NULL DEFAULT 0, refunds_checked int NOT NULL DEFAULT 0, error text,
  started_by text NOT NULL, started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz, UNIQUE (store_id, id)
);
CREATE INDEX reconciliation_runs_list ON reconciliation_runs (store_id, started_at DESC);
CREATE TABLE reconciliation_issues (
  id text PRIMARY KEY, store_id text NOT NULL, run_id text NOT NULL, kind text NOT NULL,
  payment_id text, refund_id text, provider_ref text, ours jsonb, theirs jsonb, message text NOT NULL,
  -- recovered: fixed by the run itself. open: a person has to look at it.
  status text NOT NULL CHECK (status IN ('recovered','open','resolved')),
  resolved_by text, resolved_at timestamptz, note text, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (store_id, run_id) REFERENCES reconciliation_runs (store_id, id) ON DELETE CASCADE
);
CREATE INDEX reconciliation_issues_open ON reconciliation_issues (store_id, created_at DESC) WHERE status = 'open';
CREATE INDEX reconciliation_issues_run ON reconciliation_issues (run_id);
