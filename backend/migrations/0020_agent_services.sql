-- A single, non-renewing allowance per workspace and service, shared by all its agents.
CREATE TABLE agent_services (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    service text NOT NULL CHECK (service IN ('elevenlabs', 'gemini', 'tripo')),
    secret bytea NOT NULL,
    agents uuid[] NOT NULL DEFAULT '{}',
    max_calls integer NOT NULL DEFAULT 0 CHECK (max_calls >= 0),
    used integer NOT NULL DEFAULT 0 CHECK (used >= 0),
    PRIMARY KEY (workspace_id, service)
);

CREATE TABLE tripo_logins (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    state_hash text NOT NULL,
    client_id text NOT NULL,
    verifier bytea NOT NULL,
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (workspace_id, user_id)
);
