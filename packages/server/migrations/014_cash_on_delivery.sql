-- Cash on delivery: an order that exists before its money does. Nothing changes for orders that are already there.
-- To take it back: first collect or cancel every order with amount_due > 0, then drop the three columns and restore the old list of statuses.
ALTER TABLE stores ADD COLUMN cash_on_delivery jsonb;
ALTER TABLE orders
  -- What the customer still has to pay when the parcel arrives. Zero for every order that was paid at once.
  ADD COLUMN amount_due bigint NOT NULL DEFAULT 0 CHECK (amount_due >= 0),
  -- What was due and never came, because the parcel was refused or the order cancelled.
  ADD COLUMN uncollected bigint NOT NULL DEFAULT 0 CHECK (uncollected >= 0);
ALTER TABLE orders DROP CONSTRAINT orders_payment_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_payment_status_check CHECK (payment_status IN ('pending','paid','partially_refunded','refunded','cancelled'));
CREATE INDEX orders_with_money_due ON orders (store_id, number DESC) WHERE amount_due > 0;
