-- Some gateways cannot call off a request: the customer may still confirm it on the phone after the shop has given it up.
-- Until this moment the server keeps asking about it, so that the money is found and not forgotten.
ALTER TABLE payments ADD COLUMN watch_until timestamptz;
CREATE INDEX payments_watched ON payments (next_check_at) WHERE watch_until IS NOT NULL;
