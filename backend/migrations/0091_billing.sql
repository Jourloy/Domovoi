-- The plan belongs to a person and covers every workspace that they pay for (`billing.rs`).

-- A plan without payment. Everyone who came before the plans keeps the largest one.
ALTER TABLE users ADD COLUMN gift_plan text CHECK (gift_plan IN ('pro', 'studio'));
UPDATE users SET gift_plan = 'studio' WHERE kind = 'human';

-- Who pays for a workspace: its first owner, and after they leave the next one.
CREATE FUNCTION workspace_payer(workspace uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT user_id FROM members WHERE workspace_id = workspace AND role = 'owner'
    ORDER BY joined_at, user_id LIMIT 1
$$;

-- A subscription in LavaTop. Until the first payment paid_at and paid_until are empty.
CREATE TABLE subscriptions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    plan text NOT NULL CHECK (plan IN ('pro', 'studio')),
    -- LavaTop cancels a subscription by its contract and this address.
    email text NOT NULL,
    -- The contract of the first payment; renewals name it as their parent.
    contract_id uuid NOT NULL UNIQUE,
    payment_url text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    -- The first payment did not go through: its link is of no use any more.
    failed_at timestamptz,
    paid_at timestamptz,
    paid_until timestamptz,
    -- The renewal has to be stopped; canceled_at says that LavaTop has done it.
    stopping boolean NOT NULL DEFAULT false,
    canceled_at timestamptz,
    CHECK ((paid_at IS NULL) = (paid_until IS NULL))
);
CREATE INDEX subscriptions_user ON subscriptions (user_id);
