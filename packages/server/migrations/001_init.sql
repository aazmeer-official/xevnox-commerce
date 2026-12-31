-- Money is always integer minor units (cents/paisa). Every store-owned row carries store_id,
-- and composite foreign keys make a cross-store reference impossible at the database level.
CREATE TABLE stores (
  id text PRIMARY KEY, name text NOT NULL, currency text NOT NULL CHECK (currency ~ '^[a-z]{3}$'),
  tax_inclusive boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE api_keys (
  key_hash text PRIMARY KEY, store_id text NOT NULL REFERENCES stores, kind text NOT NULL CHECK (kind IN ('public','secret')),
  revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE customers (
  id text PRIMARY KEY, store_id text NOT NULL REFERENCES stores, email text NOT NULL, name text NOT NULL,
  password_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, email), UNIQUE (store_id, id)
);
CREATE TABLE sessions (
  token_hash text PRIMARY KEY, store_id text NOT NULL, customer_id text NOT NULL, expires_at timestamptz NOT NULL,
  FOREIGN KEY (store_id, customer_id) REFERENCES customers (store_id, id) ON DELETE CASCADE
);
CREATE TABLE products (
  id text PRIMARY KEY, store_id text NOT NULL REFERENCES stores, title text NOT NULL, slug text NOT NULL,
  description text NOT NULL DEFAULT '', category text, images jsonb NOT NULL DEFAULT '[]', metadata jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, slug), UNIQUE (store_id, id)
);
CREATE INDEX products_list ON products (store_id, status, created_at DESC);
CREATE TABLE variants (
  id text PRIMARY KEY, store_id text NOT NULL, product_id text NOT NULL, sku text NOT NULL, title text NOT NULL,
  options jsonb NOT NULL DEFAULT '{}', price bigint NOT NULL CHECK (price >= 0),
  on_hand int NOT NULL DEFAULT 0 CHECK (on_hand >= 0), reserved int NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  CHECK (reserved <= on_hand),
  UNIQUE (store_id, sku), UNIQUE (store_id, id),
  FOREIGN KEY (store_id, product_id) REFERENCES products (store_id, id) ON DELETE CASCADE
);
CREATE INDEX variants_product ON variants (store_id, product_id);
CREATE TABLE inventory_transactions (
  id bigserial PRIMARY KEY, store_id text NOT NULL, variant_id text NOT NULL, delta int NOT NULL,
  reason text NOT NULL, reference text, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (store_id, variant_id) REFERENCES variants (store_id, id)
);
CREATE TABLE coupons (
  id text PRIMARY KEY, store_id text NOT NULL REFERENCES stores, code text NOT NULL,
  type text NOT NULL CHECK (type IN ('percent','fixed','free_shipping')), value bigint NOT NULL CHECK (value >= 0),
  min_subtotal bigint NOT NULL DEFAULT 0, max_discount bigint, usage_limit int, expires_at timestamptz,
  active boolean NOT NULL DEFAULT true, CHECK (type <> 'percent' OR value <= 100),
  UNIQUE (store_id, code), UNIQUE (store_id, id)
);
CREATE TABLE shipping_methods (
  id text PRIMARY KEY, store_id text NOT NULL REFERENCES stores, name text NOT NULL, country text NOT NULL,
  price bigint NOT NULL CHECK (price >= 0), free_over bigint, UNIQUE (store_id, id)
);
CREATE TABLE tax_rates (
  store_id text NOT NULL REFERENCES stores, country text NOT NULL, rate_bps int NOT NULL CHECK (rate_bps BETWEEN 0 AND 10000),
  PRIMARY KEY (store_id, country)
);
CREATE TABLE carts (
  id text PRIMARY KEY, store_id text NOT NULL REFERENCES stores, token_hash text NOT NULL, customer_id text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','converted','merged')),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days', UNIQUE (store_id, id),
  FOREIGN KEY (store_id, customer_id) REFERENCES customers (store_id, id)
);
CREATE TABLE cart_items (
  id text PRIMARY KEY, store_id text NOT NULL, cart_id text NOT NULL, variant_id text NOT NULL,
  quantity int NOT NULL CHECK (quantity BETWEEN 1 AND 999), UNIQUE (cart_id, variant_id),
  FOREIGN KEY (store_id, cart_id) REFERENCES carts (store_id, id) ON DELETE CASCADE,
  FOREIGN KEY (store_id, variant_id) REFERENCES variants (store_id, id) ON DELETE CASCADE
);
CREATE TABLE checkouts (
  id text PRIMARY KEY, store_id text NOT NULL, cart_id text NOT NULL, token_hash text NOT NULL, customer_id text,
  email text NOT NULL, shipping_address jsonb NOT NULL, billing_address jsonb NOT NULL, lines jsonb NOT NULL,
  currency text NOT NULL, subtotal bigint NOT NULL, discount bigint NOT NULL, shipping bigint NOT NULL,
  tax bigint NOT NULL, total bigint NOT NULL CHECK (total > 0), coupon_id text,
  status text NOT NULL CHECK (status IN ('pending','awaiting_payment','completed','expired','cancelled')),
  expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (store_id, id),
  FOREIGN KEY (store_id, cart_id) REFERENCES carts (store_id, id),
  FOREIGN KEY (store_id, coupon_id) REFERENCES coupons (store_id, id)
);
CREATE UNIQUE INDEX one_open_checkout_per_cart ON checkouts (cart_id) WHERE status IN ('pending','awaiting_payment');
CREATE INDEX checkouts_expiry ON checkouts (expires_at) WHERE status IN ('pending','awaiting_payment');
CREATE TABLE payments (
  id text PRIMARY KEY, store_id text NOT NULL, checkout_id text NOT NULL, provider text NOT NULL,
  provider_ref text, client_secret text, amount bigint NOT NULL, currency text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending','succeeded','failed','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (store_id, id), UNIQUE (provider, provider_ref),
  FOREIGN KEY (store_id, checkout_id) REFERENCES checkouts (store_id, id)
);
CREATE UNIQUE INDEX one_live_payment_per_checkout ON payments (checkout_id) WHERE status IN ('pending','succeeded');
CREATE TABLE orders (
  id text PRIMARY KEY, store_id text NOT NULL, number bigserial, checkout_id text NOT NULL UNIQUE, payment_id text NOT NULL,
  customer_id text, email text NOT NULL, shipping_address jsonb NOT NULL, billing_address jsonb NOT NULL,
  currency text NOT NULL, subtotal bigint NOT NULL, discount bigint NOT NULL, shipping bigint NOT NULL,
  tax bigint NOT NULL, total bigint NOT NULL,
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','processing','cancelled')),
  payment_status text NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid','partially_refunded','refunded')),
  fulfillment_status text NOT NULL DEFAULT 'unfulfilled' CHECK (fulfillment_status IN ('unfulfilled','shipped','delivered')),
  tracking_number text, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (store_id, id),
  FOREIGN KEY (store_id, checkout_id) REFERENCES checkouts (store_id, id),
  FOREIGN KEY (store_id, payment_id) REFERENCES payments (store_id, id)
);
CREATE INDEX orders_customer ON orders (store_id, customer_id, created_at DESC);
CREATE TABLE order_items (
  id text PRIMARY KEY, store_id text NOT NULL, order_id text NOT NULL, variant_id text NOT NULL, title text NOT NULL,
  sku text NOT NULL, unit_price bigint NOT NULL, quantity int NOT NULL,
  FOREIGN KEY (store_id, order_id) REFERENCES orders (store_id, id) ON DELETE CASCADE
);
CREATE TABLE refunds (
  id text PRIMARY KEY, store_id text NOT NULL, payment_id text NOT NULL, amount bigint NOT NULL CHECK (amount > 0),
  idempotency_key text NOT NULL, provider_ref text,
  status text NOT NULL CHECK (status IN ('pending','succeeded','failed')), created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, idempotency_key), FOREIGN KEY (store_id, payment_id) REFERENCES payments (store_id, id)
);
CREATE TABLE mock_intents (ref text PRIMARY KEY, amount bigint NOT NULL, currency text NOT NULL, status text NOT NULL);
CREATE TABLE audit_logs (
  id bigserial PRIMARY KEY, store_id text NOT NULL REFERENCES stores, action text NOT NULL, target text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
