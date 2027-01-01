-- Categories get a place of their own, with a tree, a picture and a text. Products and discounts keep naming them as before.
-- To take it back: drop the two foreign keys, the triggers, the three functions and the table. products.category was never changed.
CREATE TABLE categories (
  id text PRIMARY KEY, store_id text NOT NULL REFERENCES stores, name text NOT NULL, parent_id text,
  description text NOT NULL DEFAULT '', image text, position int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, name), UNIQUE (store_id, id), CHECK (parent_id <> id),
  FOREIGN KEY (store_id, parent_id) REFERENCES categories (store_id, id)
);
CREATE INDEX categories_by_parent ON categories (store_id, parent_id);
INSERT INTO categories (id, store_id, name)
  SELECT 'cat_' || substr(md5(store_id || ':' || category), 1, 24), store_id, category
  FROM (SELECT store_id, category FROM products WHERE category IS NOT NULL UNION SELECT store_id, category FROM coupons WHERE category IS NOT NULL) known;

-- A product may still name a category that nobody created before, as it always could. It is created with it.
CREATE FUNCTION ensure_category() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.category IS NOT NULL THEN
    INSERT INTO categories (id, store_id, name) VALUES ('cat_' || substr(md5(random()::text || clock_timestamp()::text), 1, 24), NEW.store_id, NEW.category)
      ON CONFLICT (store_id, name) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER product_category BEFORE INSERT OR UPDATE OF category ON products FOR EACH ROW EXECUTE FUNCTION ensure_category();
CREATE TRIGGER coupon_category BEFORE INSERT OR UPDATE OF category ON coupons FOR EACH ROW EXECUTE FUNCTION ensure_category();
-- A new name reaches products and discounts by itself.
ALTER TABLE products ADD CONSTRAINT products_category FOREIGN KEY (store_id, category) REFERENCES categories (store_id, name) ON UPDATE CASCADE;
ALTER TABLE coupons ADD CONSTRAINT coupons_category FOREIGN KEY (store_id, category) REFERENCES categories (store_id, name) ON UPDATE CASCADE;
CREATE INDEX products_any_category ON products (store_id, category);

-- The names of a category and of everything below it.
CREATE FUNCTION category_tree(store text, category text) RETURNS SETOF text LANGUAGE sql STABLE AS $$
  WITH RECURSIVE below AS (
    SELECT id, name FROM categories WHERE store_id = store AND name = category
    UNION SELECT c.id, c.name FROM categories c JOIN below b ON c.parent_id = b.id WHERE c.store_id = store
  ) SELECT name FROM below
$$;
-- The names of a category and of everything above it.
CREATE FUNCTION category_path(store text, category text) RETURNS text[] LANGUAGE sql STABLE AS $$
  WITH RECURSIVE above AS (
    SELECT id, name, parent_id FROM categories WHERE store_id = store AND name = category
    UNION SELECT c.id, c.name, c.parent_id FROM categories c JOIN above a ON a.parent_id = c.id WHERE c.store_id = store
  ) SELECT array_agg(name) FROM above
$$;

-- A key for one purpose: fewer rights, and an end. Keys from before keep all rights of a server key and never end.
ALTER TABLE api_keys ADD COLUMN permissions text[] CHECK (cardinality(permissions) > 0), ADD COLUMN expires_at timestamptz, ADD COLUMN last_used_at timestamptz;
