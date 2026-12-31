-- Stores
ALTER TABLE stores ADD COLUMN timezone text NOT NULL DEFAULT 'UTC';
ALTER TABLE stores ADD COLUMN low_stock_threshold int NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0);
ALTER TABLE stores ADD COLUMN order_counter bigint NOT NULL DEFAULT 1000;
UPDATE stores s SET order_counter = GREATEST(1000, COALESCE((SELECT max(number) FROM orders o WHERE o.store_id = s.id), 0));

-- Catalogue
ALTER TABLE products ADD COLUMN tags text[] NOT NULL DEFAULT '{}';
ALTER TABLE products ADD COLUMN attributes jsonb NOT NULL DEFAULT '{}';
CREATE INDEX products_tags ON products USING gin (tags);
ALTER TABLE variants ADD COLUMN position int NOT NULL DEFAULT 0;
ALTER TABLE variants ADD COLUMN active boolean NOT NULL DEFAULT true;
ALTER TABLE variants ADD COLUMN weight_grams int NOT NULL DEFAULT 0 CHECK (weight_grams >= 0);
ALTER TABLE variants ADD COLUMN compare_at_price bigint CHECK (compare_at_price >= 0);

-- Carts: a signed-in customer has exactly one active cart, reachable from any device.
ALTER TABLE carts ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE carts DROP CONSTRAINT carts_status_check;
ALTER TABLE carts ADD CONSTRAINT carts_status_check CHECK (status IN ('active','converted','merged','expired'));
UPDATE carts SET status = 'expired' WHERE status = 'active' AND expires_at <= now();
UPDATE carts c SET status = 'merged' WHERE status = 'active' AND customer_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM carts n WHERE n.customer_id = c.customer_id AND n.status = 'active' AND (n.expires_at, n.id) > (c.expires_at, c.id));
CREATE UNIQUE INDEX one_active_cart_per_customer ON carts (store_id, customer_id) WHERE status = 'active';

-- Promotions: a coupon has a code, an automatic promotion does not.
ALTER TABLE coupons ALTER COLUMN code DROP NOT NULL;
ALTER TABLE coupons ADD COLUMN title text NOT NULL DEFAULT '';
ALTER TABLE coupons ADD COLUMN automatic boolean NOT NULL DEFAULT false;
ALTER TABLE coupons ADD COLUMN starts_at timestamptz;
ALTER TABLE coupons ADD COLUMN per_customer_limit int CHECK (per_customer_limit > 0);
ALTER TABLE coupons ADD COLUMN category text;
ALTER TABLE coupons ADD COLUMN tag text;
ALTER TABLE coupons ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE coupons ADD CONSTRAINT coupons_code_or_automatic CHECK ((code IS NULL) = automatic);
ALTER TABLE coupons ADD CONSTRAINT coupons_automatic_unlimited CHECK (NOT automatic OR (usage_limit IS NULL AND per_customer_limit IS NULL));

-- Shipping: final price = price + price_per_kg for every started kilogram.
ALTER TABLE shipping_methods ADD COLUMN price_per_kg bigint NOT NULL DEFAULT 0 CHECK (price_per_kg >= 0);
ALTER TABLE shipping_methods ADD COLUMN max_weight_grams int CHECK (max_weight_grams > 0);
ALTER TABLE shipping_methods ADD COLUMN active boolean NOT NULL DEFAULT true;

-- Checkouts: fully discounted (zero total) checkouts are allowed.
ALTER TABLE checkouts DROP CONSTRAINT checkouts_total_check;
ALTER TABLE checkouts ADD CONSTRAINT checkouts_total_check CHECK (total >= 0);
ALTER TABLE checkouts ADD COLUMN discount_label text;
ALTER TABLE checkouts ADD COLUMN shipping_label text;

-- Orders: numbers are now per store, and 'cancelling' blocks fulfilment while the refund runs.
ALTER TABLE orders ALTER COLUMN number DROP DEFAULT;
DROP SEQUENCE IF EXISTS orders_number_seq;
ALTER TABLE orders ADD CONSTRAINT orders_store_number UNIQUE (store_id, number);
ALTER TABLE orders DROP CONSTRAINT orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN ('confirmed','processing','cancelling','cancelled'));
ALTER TABLE orders ADD COLUMN discount_label text;
ALTER TABLE orders ADD COLUMN shipping_label text;
CREATE INDEX orders_created ON orders (store_id, created_at);
CREATE INDEX order_items_order ON order_items (store_id, order_id);
CREATE INDEX refunds_created ON refunds (store_id, created_at);
CREATE UNIQUE INDEX refunds_provider_ref ON refunds (payment_id, provider_ref) WHERE provider_ref IS NOT NULL;
CREATE TABLE shipments (
  id text PRIMARY KEY, store_id text NOT NULL, order_id text NOT NULL, carrier text, tracking_number text, tracking_url text,
  status text NOT NULL DEFAULT 'shipped' CHECK (status IN ('shipped','in_transit','delivered','returned')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, order_id), FOREIGN KEY (store_id, order_id) REFERENCES orders (store_id, id) ON DELETE CASCADE
);
INSERT INTO shipments (id, store_id, order_id, tracking_number, status)
  SELECT 'shp_' || substr(id, 5), store_id, id, tracking_number, fulfillment_status FROM orders WHERE fulfillment_status <> 'unfulfilled';

-- Customers
CREATE TABLE addresses (
  id text PRIMARY KEY, store_id text NOT NULL, customer_id text NOT NULL, address jsonb NOT NULL,
  is_default boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (store_id, customer_id) REFERENCES customers (store_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX one_default_address ON addresses (store_id, customer_id) WHERE is_default;
CREATE INDEX addresses_customer ON addresses (store_id, customer_id);

-- Staff, API keys and audit trail
ALTER TABLE admin_users ADD COLUMN role text NOT NULL DEFAULT 'owner' CHECK (role IN ('owner','manager','support'));
ALTER TABLE admin_users ALTER COLUMN role DROP DEFAULT;
ALTER TABLE admin_users ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE api_keys ADD COLUMN id text;
ALTER TABLE api_keys ADD COLUMN name text NOT NULL DEFAULT 'default';
ALTER TABLE api_keys ADD COLUMN hint text NOT NULL DEFAULT '';
UPDATE api_keys SET id = 'key_' || substr(key_hash, 1, 24);
ALTER TABLE api_keys ALTER COLUMN id SET NOT NULL;
ALTER TABLE api_keys ADD CONSTRAINT api_keys_id UNIQUE (id);
ALTER TABLE audit_logs ADD COLUMN actor text NOT NULL DEFAULT 'system';
CREATE INDEX audit_logs_store ON audit_logs (store_id, id DESC);

-- Transactional outbox: an event exists only if the change it describes was committed.
CREATE TABLE events (
  id text PRIMARY KEY, store_id text NOT NULL REFERENCES stores, type text NOT NULL, payload jsonb NOT NULL,
  dedupe_key text, created_at timestamptz NOT NULL DEFAULT now(),
  plugins_done text[] NOT NULL DEFAULT '{}', attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(), handled_at timestamptz,
  UNIQUE (store_id, id), UNIQUE (store_id, dedupe_key)
);
CREATE INDEX events_due ON events (next_attempt_at) WHERE handled_at IS NULL;
CREATE TABLE webhook_endpoints (
  id text PRIMARY KEY, store_id text NOT NULL REFERENCES stores, url text NOT NULL, secret text NOT NULL,
  events text[] NOT NULL, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (store_id, id)
);
CREATE TABLE webhook_deliveries (
  id text PRIMARY KEY, store_id text NOT NULL, endpoint_id text NOT NULL, event_id text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','delivered','failed')), attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now(), delivered_at timestamptz,
  UNIQUE (endpoint_id, event_id), UNIQUE (store_id, id),
  FOREIGN KEY (store_id, endpoint_id) REFERENCES webhook_endpoints (store_id, id) ON DELETE CASCADE,
  FOREIGN KEY (store_id, event_id) REFERENCES events (store_id, id) ON DELETE CASCADE
);
CREATE INDEX webhook_deliveries_due ON webhook_deliveries (next_attempt_at) WHERE status = 'pending';
CREATE INDEX webhook_deliveries_store ON webhook_deliveries (store_id, created_at DESC);
CREATE TABLE webhook_attempts (
  id bigserial PRIMARY KEY, delivery_id text NOT NULL REFERENCES webhook_deliveries ON DELETE CASCADE, attempt int NOT NULL,
  response_status int, error text, duration_ms int NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX webhook_attempts_delivery ON webhook_attempts (delivery_id);

-- Shared between server instances, unlike the in-memory limiter.
CREATE TABLE rate_limits (key text PRIMARY KEY, count int NOT NULL, reset_at timestamptz NOT NULL);
