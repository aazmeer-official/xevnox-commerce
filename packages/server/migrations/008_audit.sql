-- Two rules that only the program kept so far, found by an independent audit. Nothing is deleted or changed in existing rows.
-- To take it back: drop the two new constraints, and add them again with (file_id) and (store_id, order_id) as in 005 and 004.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM downloads d JOIN digital_files f ON f.id = d.file_id WHERE f.store_id <> d.store_id) THEN
    RAISE EXCEPTION 'A download belongs to one store and its file to another. Nothing was changed; compare downloads.store_id with digital_files.store_id before migrating.';
  END IF;
  IF EXISTS (SELECT 1 FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.checkout_id <> o.checkout_id) THEN
    RAISE EXCEPTION 'A payment belongs to an order from another checkout. Nothing was changed; run the doctor of the old version and look at payments.order_id before migrating.';
  END IF;
END $$;

-- A store can only hand out its own files.
ALTER TABLE digital_files ADD CONSTRAINT digital_files_store_id UNIQUE (store_id, id);
ALTER TABLE downloads DROP CONSTRAINT downloads_file_id_fkey;
ALTER TABLE downloads ADD CONSTRAINT downloads_file FOREIGN KEY (store_id, file_id) REFERENCES digital_files (store_id, id) ON DELETE CASCADE;
CREATE INDEX downloads_by_file ON downloads (store_id, file_id);

-- A payment pays the order that its own checkout became. order_id stays empty for surplus money, which this rule leaves alone.
ALTER TABLE orders ADD CONSTRAINT orders_of_checkout UNIQUE (store_id, checkout_id, id);
ALTER TABLE payments DROP CONSTRAINT payments_order;
ALTER TABLE payments ADD CONSTRAINT payments_order FOREIGN KEY (store_id, checkout_id, order_id) REFERENCES orders (store_id, checkout_id, id);
