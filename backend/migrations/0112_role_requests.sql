-- Agents ask other roles of the team for a part of the work ("Requests between roles" in docs/api.md).

-- Whom the role may ask, where the owner has changed the standard: [{"roleId", "mode", "max"}]. `free` — by itself, up to
-- `max` things for one issue; `ask` — a person decides each time; `no` — never. Roles go by the ids issues know them by.
ALTER TABLE roles ADD COLUMN asks jsonb NOT NULL DEFAULT '[]';

CREATE TABLE role_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- The issue the asker works on: it waits for what it has asked for.
    issue_id uuid NOT NULL REFERENCES issues ON DELETE CASCADE,
    agent_id uuid REFERENCES users ON DELETE SET NULL,
    from_role_id uuid REFERENCES roles ON DELETE SET NULL,
    role_id uuid REFERENCES roles ON DELETE SET NULL,
    role_name text NOT NULL,
    -- [{"title", "task"}], each becomes an issue of its own.
    items jsonb NOT NULL,
    state text NOT NULL CHECK (state IN ('asked', 'granted', 'declined')),
    -- The question a person decides on; it stands while this is `asked`.
    comment_id uuid REFERENCES comments ON DELETE SET NULL,
    -- The comment of a person that allows it. One comment allows one request.
    approval_id uuid UNIQUE REFERENCES comments ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX role_requests_issue ON role_requests (issue_id);

-- What was asked for, and how many times the asker has sent it back.
ALTER TABLE issues
    ADD COLUMN request_id uuid REFERENCES role_requests ON DELETE SET NULL,
    ADD COLUMN request_returns int NOT NULL DEFAULT 0;
CREATE INDEX issues_request ON issues (request_id) WHERE request_id IS NOT NULL;
