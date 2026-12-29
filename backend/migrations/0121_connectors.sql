-- Assistants that live in a browser, such as Claude or ChatGPT: they connect through OAuth instead of an app with a code.
ALTER TABLE assistants
    -- Who has connected: the address of its description, or what it registered with. NULL: through the app.
    ADD COLUMN client_id text,
    -- Where its sign-in went back to, '' for a program on a computer.
    ADD COLUMN client_host text,
    ADD COLUMN read_only boolean NOT NULL DEFAULT false;

-- One sign-in. The same assistant may be signed in from several places.
CREATE TABLE oauth_grants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    assistant_id uuid NOT NULL REFERENCES assistants ON DELETE CASCADE,
    client_id text NOT NULL,
    redirect_uri text NOT NULL,
    -- base64url of the SHA-256 of the client's verifier (PKCE).
    challenge text NOT NULL,
    code_hash text NOT NULL UNIQUE,
    code_expires_at timestamptz NOT NULL,
    -- A code that comes again ends the sign-in.
    code_used boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX oauth_grants_assistant ON oauth_grants (assistant_id);

CREATE TABLE oauth_tokens (
    token_hash text PRIMARY KEY,
    grant_id uuid NOT NULL REFERENCES oauth_grants ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('access', 'refresh')),
    expires_at timestamptz NOT NULL,
    -- A refresh token is traded for a new one; one that comes again long after that ends the sign-in.
    replaced_at timestamptz
);
CREATE INDEX oauth_tokens_grant ON oauth_tokens (grant_id);
CREATE INDEX oauth_tokens_expiry ON oauth_tokens (expires_at);
