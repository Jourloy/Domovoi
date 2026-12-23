-- All earlier orders renew every 30 days, including those still awaiting payment.
ALTER TABLE subscriptions ADD COLUMN interval_months integer NOT NULL DEFAULT 1
    CHECK (interval_months IN (1, 6, 12));
