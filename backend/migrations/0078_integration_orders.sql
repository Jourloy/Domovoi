CREATE TABLE integration_orders (
    job uuid PRIMARY KEY,
    issue_id uuid UNIQUE NOT NULL REFERENCES issues ON DELETE CASCADE,
    secret bytea,
    minutes integer NOT NULL,
    lease uuid,
    claimed_at timestamptz,
    finished_at timestamptz,
    tokens integer
);
