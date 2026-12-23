-- One-time codes that connect the tray app: the owner confirms on the site, the app trades the code
-- for agent keys. Only the SHA-256 of the code is kept; challenge is the SHA-256 of the app's verifier.
CREATE TABLE connection_codes (
    code_hash text PRIMARY KEY,
    challenge text NOT NULL,
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    created_by uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    agents text[] NOT NULL,
    expires_at timestamptz NOT NULL
);
