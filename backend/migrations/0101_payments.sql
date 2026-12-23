-- Payments go through the payment service of the hosted site (`billing.rs`): an order there is a payment, and once it is
-- paid it has a subscription. Nobody had paid before this, so there is nothing to keep.
DROP TABLE subscriptions;
CREATE TABLE subscriptions (
    -- The payment service knows the order by it.
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    plan text NOT NULL CHECK (plan IN ('pro', 'studio')),
    -- Where receipts go.
    email text NOT NULL,
    payment_id uuid NOT NULL UNIQUE,
    subscription_id uuid UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    -- The payment did not go through: its link is of no use any more.
    failed_at timestamptz,
    -- When the API learned of the first payment.
    paid_at timestamptz,
    paid_until timestamptz,
    -- The renewal has to be stopped; canceled_at says that it is.
    stopping boolean NOT NULL DEFAULT false,
    canceled_at timestamptz,
    checked_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((paid_at IS NULL) = (paid_until IS NULL)),
    CHECK ((paid_at IS NULL) = (subscription_id IS NULL))
);
CREATE INDEX subscriptions_user ON subscriptions (user_id);
