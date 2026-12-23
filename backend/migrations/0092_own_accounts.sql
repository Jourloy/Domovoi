-- Accounts of a server that people run themselves (`accounts.rs`). With Jourloy Auth these tables stay empty.
-- The address a person signs in with is users.account_id.
CREATE TABLE own_accounts (
    user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    -- iterations$salt$hash of PBKDF2-HMAC-SHA256, both in base64.
    password text NOT NULL,
    -- Runs the whole server.
    admin boolean NOT NULL DEFAULT false
);
-- A browser that is signed in. Only SHA-256 of the cookie and of the access tokens is kept.
CREATE TABLE own_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES own_accounts ON DELETE CASCADE,
    cookie_hash text NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX own_sessions_user ON own_sessions (user_id);
CREATE TABLE own_tokens (
    token_hash text PRIMARY KEY,
    session_id uuid NOT NULL REFERENCES own_sessions ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX own_tokens_session ON own_tokens (session_id);

-- `own`: no limits, for everyone on such a server.
ALTER TABLE users DROP CONSTRAINT users_gift_plan_check;
ALTER TABLE users ADD CONSTRAINT users_gift_plan_check CHECK (gift_plan IN ('pro', 'studio', 'own'));
