-- ---- Stores ----
ALTER TABLE stores ADD COLUMN status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended'));
ALTER TABLE stores ADD COLUMN alert_email text;
ALTER TABLE stores ADD COLUMN payment_return_url text;
ALTER TABLE stores ADD COLUMN invoice_details text NOT NULL DEFAULT '';
ALTER TABLE stores ADD COLUMN return_window_days int NOT NULL DEFAULT 30 CHECK (return_window_days >= 0);
ALTER TABLE stores ADD COLUMN reviews_need_approval boolean NOT NULL DEFAULT true;
ALTER TABLE stores ADD COLUMN gift_card_valid_days int CHECK (gift_card_valid_days > 0);
ALTER TABLE stores ADD COLUMN bank_transfer jsonb;
ALTER TABLE stores ADD COLUMN low_stock_alerts boolean NOT NULL DEFAULT true;
CREATE TABLE store_usage (store_id text NOT NULL REFERENCES stores, day date NOT NULL, requests bigint NOT NULL DEFAULT 0, PRIMARY KEY (store_id, day));
CREATE TABLE store_plugins (
  store_id text NOT NULL REFERENCES stores, plugin text NOT NULL, enabled boolean NOT NULL,
  updated_by text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (store_id, plugin)
);

-- ---- Catalogue ----
ALTER TABLE products ADD COLUMN kind text NOT NULL DEFAULT 'physical' CHECK (kind IN ('physical','digital','gift_card'));
ALTER TABLE products ADD COLUMN featured boolean NOT NULL DEFAULT false;
ALTER TABLE products ADD COLUMN seo_title text;
ALTER TABLE products ADD COLUMN seo_description text;
ALTER TABLE products ADD COLUMN tax_class text NOT NULL DEFAULT 'standard';
ALTER TABLE variants ADD COLUMN barcode text;
ALTER TABLE variants ADD COLUMN length_mm int CHECK (length_mm > 0);
ALTER TABLE variants ADD COLUMN width_mm int CHECK (width_mm > 0);
ALTER TABLE variants ADD COLUMN height_mm int CHECK (height_mm > 0);
CREATE INDEX variants_barcode ON variants (store_id, barcode) WHERE barcode IS NOT NULL;
CREATE INDEX products_category ON products (store_id, category) WHERE status = 'active';
CREATE INDEX products_featured ON products (store_id) WHERE featured AND status = 'active';

CREATE TABLE collections (
  id text PRIMARY KEY, store_id text NOT NULL REFERENCES stores, slug text NOT NULL, title text NOT NULL, description text NOT NULL DEFAULT '', image text,
  active boolean NOT NULL DEFAULT true, position int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (store_id, slug), UNIQUE (store_id, id)
);
CREATE TABLE collection_products (
  store_id text NOT NULL, collection_id text NOT NULL, product_id text NOT NULL, position int NOT NULL DEFAULT 0, PRIMARY KEY (collection_id, product_id),
  FOREIGN KEY (store_id, collection_id) REFERENCES collections (store_id, id) ON DELETE CASCADE,
  FOREIGN KEY (store_id, product_id) REFERENCES products (store_id, id) ON DELETE CASCADE
);
CREATE INDEX collection_products_product ON collection_products (product_id);

CREATE TABLE digital_files (
  id text PRIMARY KEY, store_id text NOT NULL, variant_id text NOT NULL, storage_key text NOT NULL, filename text NOT NULL, content_type text NOT NULL, size int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY (store_id, variant_id) REFERENCES variants (store_id, id) ON DELETE CASCADE
);
CREATE INDEX digital_files_variant ON digital_files (variant_id);
-- What a buyer may download. The token is for the link in the email; signed-in customers use their session instead.
CREATE TABLE downloads (
  store_id text NOT NULL, order_id text NOT NULL, file_id text NOT NULL REFERENCES digital_files ON DELETE CASCADE, token_hash text NOT NULL UNIQUE,
  remaining int NOT NULL CHECK (remaining >= 0), expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (order_id, file_id),
  FOREIGN KEY (store_id, order_id) REFERENCES orders (store_id, id) ON DELETE CASCADE
);

-- ---- Stock by location ----
-- stock_levels holds what is physically where. variants.on_hand is the sum, kept by a trigger, so availability stays one cheap read.
CREATE TABLE locations (
  id text PRIMARY KEY, store_id text NOT NULL REFERENCES stores, name text NOT NULL, address jsonb NOT NULL DEFAULT '{}',
  priority int NOT NULL DEFAULT 0, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (store_id, name), UNIQUE (store_id, id)
);
INSERT INTO locations (id, store_id, name) SELECT 'loc_' || substr(md5(id), 1, 24), id, 'Main' FROM stores;
CREATE TABLE stock_levels (
  store_id text NOT NULL, variant_id text NOT NULL, location_id text NOT NULL, on_hand int NOT NULL CHECK (on_hand >= 0), PRIMARY KEY (variant_id, location_id),
  FOREIGN KEY (store_id, variant_id) REFERENCES variants (store_id, id) ON DELETE CASCADE, FOREIGN KEY (store_id, location_id) REFERENCES locations (store_id, id)
);
-- Filled before the trigger exists: the totals in variants are already right.
INSERT INTO stock_levels (store_id, variant_id, location_id, on_hand) SELECT v.store_id, v.id, l.id, v.on_hand FROM variants v JOIN locations l ON l.store_id = v.store_id;
CREATE FUNCTION total_stock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN UPDATE variants SET on_hand = on_hand - OLD.on_hand WHERE id = OLD.variant_id;
  ELSIF TG_OP = 'INSERT' THEN UPDATE variants SET on_hand = on_hand + NEW.on_hand WHERE id = NEW.variant_id;
  ELSE UPDATE variants SET on_hand = on_hand + NEW.on_hand - OLD.on_hand WHERE id = NEW.variant_id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER stock_level_total AFTER INSERT OR UPDATE OF on_hand OR DELETE ON stock_levels FOR EACH ROW EXECUTE FUNCTION total_stock();
ALTER TABLE inventory_transactions ADD COLUMN location_id text;
CREATE INDEX inventory_transactions_variant ON inventory_transactions (store_id, variant_id, id DESC);

-- ---- Carts ----
-- The same variant may appear twice with different details, such as two engravings.
ALTER TABLE cart_items ADD COLUMN metadata jsonb NOT NULL DEFAULT '{}';
ALTER TABLE cart_items DROP CONSTRAINT cart_items_cart_id_variant_id_key;
CREATE UNIQUE INDEX one_cart_line ON cart_items (cart_id, variant_id, md5(metadata::text));

-- ---- Promotions ----
ALTER TABLE coupons ADD COLUMN product_ids text[];
ALTER TABLE coupons ADD COLUMN combinable boolean NOT NULL DEFAULT false;
-- A checkout can use several combinable promotions, so usage is counted here instead of in checkouts.coupon_id.
CREATE TABLE checkout_discounts (
  checkout_id text NOT NULL, coupon_id text NOT NULL, store_id text NOT NULL, label text NOT NULL, amount bigint NOT NULL CHECK (amount >= 0), PRIMARY KEY (checkout_id, coupon_id),
  FOREIGN KEY (store_id, checkout_id) REFERENCES checkouts (store_id, id) ON DELETE CASCADE, FOREIGN KEY (store_id, coupon_id) REFERENCES coupons (store_id, id)
);
INSERT INTO checkout_discounts SELECT id, coupon_id, store_id, COALESCE(discount_label, ''), discount FROM checkouts WHERE coupon_id IS NOT NULL;
CREATE INDEX checkout_discounts_coupon ON checkout_discounts (coupon_id);
ALTER TABLE checkouts DROP COLUMN coupon_id;

-- ---- Shipping zones ----
CREATE TABLE shipping_zones (
  id text PRIMARY KEY, store_id text NOT NULL REFERENCES stores, name text NOT NULL,
  -- Country codes, or '*' for every country. Regions narrow a zone down and are compared without regard to case.
  countries text[] NOT NULL CHECK (cardinality(countries) > 0), regions text[] NOT NULL DEFAULT '{}',
  -- Only offered where no other zone matches: "rest of the world".
  fallback boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (store_id, name), UNIQUE (store_id, id)
);
INSERT INTO shipping_zones (id, store_id, name, countries)
  SELECT 'zone_' || substr(md5(store_id || country), 1, 24), store_id, CASE WHEN country = '*' THEN 'Everywhere' ELSE country END, ARRAY[country] FROM (SELECT DISTINCT store_id, country FROM shipping_methods) z;
ALTER TABLE shipping_methods ADD COLUMN zone_id text;
UPDATE shipping_methods m SET zone_id = z.id FROM shipping_zones z WHERE z.store_id = m.store_id AND z.countries = ARRAY[m.country];
ALTER TABLE shipping_methods ALTER COLUMN zone_id SET NOT NULL;
ALTER TABLE shipping_methods ADD CONSTRAINT shipping_methods_zone FOREIGN KEY (store_id, zone_id) REFERENCES shipping_zones (store_id, id);
ALTER TABLE shipping_methods DROP COLUMN country;

-- ---- Taxes ----
ALTER TABLE tax_rates ADD COLUMN region text NOT NULL DEFAULT '';
ALTER TABLE tax_rates ADD COLUMN tax_class text NOT NULL DEFAULT 'standard';
ALTER TABLE tax_rates ADD COLUMN name text NOT NULL DEFAULT 'Tax';
ALTER TABLE tax_rates ADD COLUMN applies_to_shipping boolean NOT NULL DEFAULT false;
ALTER TABLE tax_rates DROP CONSTRAINT tax_rates_pkey;
ALTER TABLE tax_rates ADD PRIMARY KEY (store_id, country, region, tax_class);
ALTER TABLE customers ADD COLUMN tax_exempt boolean NOT NULL DEFAULT false;
ALTER TABLE customers ADD COLUMN disabled_at timestamptz;
ALTER TABLE customers ADD COLUMN metadata jsonb NOT NULL DEFAULT '{}';

-- ---- Checkouts and orders keep the full calculation ----
ALTER TABLE checkouts ADD COLUMN discounts jsonb NOT NULL DEFAULT '[]';
ALTER TABLE checkouts ADD COLUMN tax_lines jsonb NOT NULL DEFAULT '[]';
ALTER TABLE checkouts ADD COLUMN shipping_method_id text;
ALTER TABLE checkouts ADD COLUMN coupon_code text;
ALTER TABLE checkouts ADD COLUMN note text;
ALTER TABLE checkouts ADD COLUMN metadata jsonb NOT NULL DEFAULT '{}';
CREATE INDEX checkouts_by_date ON checkouts (store_id, created_at);
ALTER TABLE orders ADD COLUMN discounts jsonb NOT NULL DEFAULT '[]';
ALTER TABLE orders ADD COLUMN tax_lines jsonb NOT NULL DEFAULT '[]';
ALTER TABLE orders ADD COLUMN note text;
ALTER TABLE orders ADD COLUMN metadata jsonb NOT NULL DEFAULT '{}';
ALTER TABLE orders ADD COLUMN requires_shipping boolean NOT NULL DEFAULT true;
UPDATE orders SET discounts = jsonb_build_array(jsonb_build_object('label', COALESCE(discount_label, 'Discount'), 'amount', discount)) WHERE discount > 0;
UPDATE orders SET tax_lines = jsonb_build_array(jsonb_build_object('name', 'Tax', 'amount', tax)) WHERE tax > 0;

-- Each item now knows its share of discount and tax, so returning one item refunds exactly what it cost.
ALTER TABLE order_items ADD COLUMN product_id text;
ALTER TABLE order_items ADD COLUMN discount bigint NOT NULL DEFAULT 0;
ALTER TABLE order_items ADD COLUMN tax bigint NOT NULL DEFAULT 0;
ALTER TABLE order_items ADD COLUMN requires_shipping boolean NOT NULL DEFAULT true;
ALTER TABLE order_items ADD COLUMN metadata jsonb NOT NULL DEFAULT '{}';
ALTER TABLE order_items ADD CONSTRAINT order_items_key UNIQUE (store_id, id);
UPDATE order_items i SET product_id = v.product_id FROM variants v WHERE v.id = i.variant_id;
-- Older orders only stored totals. They are shared out by value; the rounding difference goes to the most expensive line, so the sums stay exact.
WITH shares AS (
  SELECT i.id, o.discount, o.tax, o.subtotal, i.unit_price * i.quantity AS value,
    CASE WHEN o.subtotal > 0 THEN o.discount * (i.unit_price * i.quantity) / o.subtotal ELSE 0 END AS d,
    CASE WHEN o.subtotal > 0 THEN o.tax * (i.unit_price * i.quantity) / o.subtotal ELSE 0 END AS t,
    i.order_id, row_number() OVER (PARTITION BY i.order_id ORDER BY i.unit_price * i.quantity DESC, i.id) AS place
  FROM order_items i JOIN orders o ON o.id = i.order_id
), sums AS (SELECT *, sum(d) OVER (PARTITION BY order_id) AS all_d, sum(t) OVER (PARTITION BY order_id) AS all_t FROM shares)
UPDATE order_items i SET discount = s.d + CASE WHEN s.place = 1 THEN s.discount - s.all_d ELSE 0 END, tax = s.t + CASE WHEN s.place = 1 THEN s.tax - s.all_t ELSE 0 END
  FROM sums s WHERE s.id = i.id;
CREATE INDEX order_items_product ON order_items (store_id, product_id);

-- Which location each sold item came from, so a cancellation puts it back in the same place.
CREATE TABLE order_item_stock (
  store_id text NOT NULL, order_item_id text NOT NULL, location_id text NOT NULL, quantity int NOT NULL CHECK (quantity > 0), PRIMARY KEY (order_item_id, location_id),
  FOREIGN KEY (store_id, order_item_id) REFERENCES order_items (store_id, id) ON DELETE CASCADE, FOREIGN KEY (store_id, location_id) REFERENCES locations (store_id, id)
);
INSERT INTO order_item_stock SELECT i.store_id, i.id, l.id, i.quantity FROM order_items i JOIN locations l ON l.store_id = i.store_id;

CREATE TABLE order_notes (
  id text PRIMARY KEY, store_id text NOT NULL, order_id text NOT NULL, author text NOT NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (store_id, order_id) REFERENCES orders (store_id, id) ON DELETE CASCADE
);
CREATE INDEX order_notes_order ON order_notes (order_id, created_at);
-- Links in emails that open one order without signing in.
CREATE TABLE order_links (
  token_hash text PRIMARY KEY, store_id text NOT NULL, order_id text NOT NULL, expires_at timestamptz NOT NULL,
  FOREIGN KEY (store_id, order_id) REFERENCES orders (store_id, id) ON DELETE CASCADE
);
CREATE INDEX order_links_order ON order_links (order_id);
CREATE INDEX audit_logs_target ON audit_logs (store_id, target, id);

-- ---- Returns ----
CREATE TABLE returns (
  id text PRIMARY KEY, store_id text NOT NULL, order_id text NOT NULL, number bigint NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','rejected','cancelled','received','refunded')),
  reason text NOT NULL, staff_note text, refund_amount bigint, refund_key text,
  requested_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (store_id, id), UNIQUE (store_id, number),
  FOREIGN KEY (store_id, order_id) REFERENCES orders (store_id, id) ON DELETE CASCADE
);
ALTER TABLE stores ADD COLUMN return_counter bigint NOT NULL DEFAULT 0;
CREATE INDEX returns_list ON returns (store_id, created_at DESC);
CREATE INDEX returns_order ON returns (order_id);
CREATE TABLE return_items (
  store_id text NOT NULL, return_id text NOT NULL, order_item_id text NOT NULL, quantity int NOT NULL CHECK (quantity > 0), restocked boolean NOT NULL DEFAULT false, PRIMARY KEY (return_id, order_item_id),
  FOREIGN KEY (store_id, return_id) REFERENCES returns (store_id, id) ON DELETE CASCADE, FOREIGN KEY (store_id, order_item_id) REFERENCES order_items (store_id, id)
);
CREATE INDEX return_items_item ON return_items (order_item_id);

-- ---- Reviews ----
CREATE TABLE reviews (
  id text PRIMARY KEY, store_id text NOT NULL, product_id text NOT NULL, customer_id text, author text NOT NULL,
  rating int NOT NULL CHECK (rating BETWEEN 1 AND 5), title text NOT NULL DEFAULT '', body text NOT NULL DEFAULT '', reply text,
  status text NOT NULL CHECK (status IN ('pending','approved','rejected')), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (store_id, product_id) REFERENCES products (store_id, id) ON DELETE CASCADE,
  FOREIGN KEY (store_id, customer_id) REFERENCES customers (store_id, id) ON DELETE SET NULL (customer_id)
);
CREATE UNIQUE INDEX one_review_per_customer ON reviews (product_id, customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX reviews_product ON reviews (product_id, created_at DESC) WHERE status = 'approved';
CREATE INDEX reviews_store ON reviews (store_id, status, created_at DESC);

-- ---- Staff: a store can define its own roles next to owner, manager and support ----
ALTER TABLE admin_users DROP CONSTRAINT admin_users_role_check;
CREATE TABLE staff_roles (
  store_id text NOT NULL REFERENCES stores, name text NOT NULL CHECK (name ~ '^[a-z][a-z0-9-]{1,39}$' AND name NOT IN ('owner','manager','support','secret_key')),
  permissions text[] NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (store_id, name)
);

-- ---- Webhook secret rotation ----
ALTER TABLE webhook_endpoints ADD COLUMN previous_secret text;
ALTER TABLE webhook_endpoints ADD COLUMN previous_secret_expires_at timestamptz;
ALTER TABLE webhook_endpoints ADD COLUMN failures int NOT NULL DEFAULT 0;
