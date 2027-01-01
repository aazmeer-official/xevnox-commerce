-- Found with scripts/load-test.mjs on a shop with 5,000 products, 10,000 customers and 50,000 orders. Nothing here changes what the data means.

-- Ids are unique across all stores, and many queries follow an id without naming the store. An index that starts with store_id does not help those.
DROP INDEX variants_product;
CREATE INDEX variants_product ON variants (product_id, position);
DROP INDEX order_items_order;
CREATE INDEX order_items_order ON order_items (order_id);
DROP INDEX payments_by_order;
CREATE INDEX payments_by_order ON payments (order_id) WHERE order_id IS NOT NULL;
DROP INDEX inventory_transactions_variant;
CREATE INDEX inventory_transactions_variant ON inventory_transactions (variant_id, id DESC);

CREATE INDEX order_items_variant ON order_items (variant_id);
CREATE INDEX payments_by_gift_card ON payments (gift_card_id) WHERE gift_card_id IS NOT NULL;
CREATE INDEX gift_card_entries_payment ON gift_card_entries (payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX orders_email ON orders (store_id, email, created_at);
CREATE INDEX checkouts_cart ON checkouts (cart_id);
CREATE INDEX checkouts_email ON checkouts (store_id, email);
CREATE INDEX checkouts_customer ON checkouts (customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX carts_customer ON carts (customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX customers_list ON customers (store_id, created_at DESC);
CREATE INDEX sessions_customer ON sessions (customer_id);
CREATE INDEX auth_tokens_customer ON auth_tokens (customer_id);
CREATE INDEX reviews_customer ON reviews (customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX shipments_tracking ON shipments (store_id, tracking_number) WHERE tracking_number IS NOT NULL;
CREATE INDEX webhook_deliveries_event ON webhook_deliveries (event_id);

-- Everything the product search looks at, in one place. The database keeps it up to date, also when products are imported with SQL.
ALTER TABLE products ADD COLUMN search_text text NOT NULL DEFAULT '';
CREATE FUNCTION product_search_text(product text, title text, description text, category text, tags text[]) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT lower(concat_ws(' ', title, category, array_to_string(tags, ' '), (SELECT string_agg(concat_ws(' ', v.sku, v.barcode), ' ') FROM variants v WHERE v.product_id = product), description))
$$;
CREATE FUNCTION set_product_search_text() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_text := product_search_text(NEW.id, NEW.title, NEW.description, NEW.category, NEW.tags);
  RETURN NEW;
END $$;
CREATE TRIGGER product_search_text BEFORE INSERT OR UPDATE OF title, description, category, tags ON products FOR EACH ROW EXECUTE FUNCTION set_product_search_text();
CREATE FUNCTION refresh_product_search_text() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE products p SET search_text = product_search_text(p.id, p.title, p.description, p.category, p.tags) WHERE p.id = COALESCE(NEW.product_id, OLD.product_id);
  RETURN NULL;
END $$;
-- Only when the numbers change. Stock changes with every order and must not touch the product.
CREATE TRIGGER variant_search_text AFTER INSERT OR DELETE OR UPDATE OF sku, barcode ON variants FOR EACH ROW EXECUTE FUNCTION refresh_product_search_text();
UPDATE products p SET search_text = product_search_text(p.id, p.title, p.description, p.category, p.tags);

-- pg_trgm comes with PostgreSQL and makes searching for a part of a word fast. Some hosts do not allow it. The search then works without it, only slower.
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
  CREATE INDEX products_search ON products USING gin (search_text gin_trgm_ops);
  CREATE INDEX orders_people ON orders USING gin ((email || ' ' || COALESCE(shipping_address->>'name', '')) gin_trgm_ops);
EXCEPTION WHEN insufficient_privilege OR undefined_file OR feature_not_supported OR undefined_object THEN
  RAISE NOTICE 'pg_trgm is not available, so searches read every row: %', SQLERRM;
END $$;
