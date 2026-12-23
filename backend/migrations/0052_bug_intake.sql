-- A project's link for bug reports from its game or site. Only the SHA-256 of the token is kept. Reports arrive as
-- issues by the workspace's "intake" user: it is neither a person nor an agent, has no keys and is not a member.
ALTER TABLE users DROP CONSTRAINT users_kind_check;
ALTER TABLE users ADD CONSTRAINT users_kind_check CHECK (kind IN ('human', 'app', 'intake'));
ALTER TABLE users DROP CONSTRAINT users_check1;
ALTER TABLE users ADD CONSTRAINT users_check1 CHECK ((kind IN ('app', 'intake')) = (workspace_id IS NOT NULL));
CREATE UNIQUE INDEX users_intake ON users (workspace_id) WHERE kind = 'intake';

CREATE TABLE bug_intakes (
    project_id uuid PRIMARY KEY REFERENCES projects ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    -- A status in use here is not deleted (409), like one of a workflow step.
    status_id uuid NOT NULL REFERENCES statuses,
    issued_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bug_intake_labels (
    project_id uuid NOT NULL REFERENCES bug_intakes ON DELETE CASCADE,
    label_id uuid NOT NULL REFERENCES labels ON DELETE CASCADE,
    PRIMARY KEY (project_id, label_id)
);
