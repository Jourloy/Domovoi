-- Existing checkouts and renewals keep the terms the person accepted.
ALTER TABLE subscriptions ADD COLUMN currency text, ADD COLUMN price bigint;
UPDATE subscriptions SET currency = 'RUB', price = CASE plan WHEN 'pro' THEN 2000 ELSE 10000 END;
ALTER TABLE subscriptions
    ALTER COLUMN currency SET NOT NULL, ALTER COLUMN price SET NOT NULL,
    ADD CHECK (currency IN ('USD', 'RUB') AND price > 0);
