CREATE TABLE workspaces (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text NOT NULL UNIQUE,
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- A person (human, tied to a Jourloy Auth account) or an agent (app, belongs to one workspace).
-- An agent is never deleted: it is disabled, so its issues and comments keep their author.
CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind text NOT NULL CHECK (kind IN ('human', 'app')),
    name text NOT NULL DEFAULT '',
    account_id text UNIQUE,
    workspace_id uuid REFERENCES workspaces ON DELETE CASCADE,
    disabled_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((kind = 'human') = (account_id IS NOT NULL)),
    CHECK ((kind = 'app') = (workspace_id IS NOT NULL))
);
-- Agents are called by name in comments (@codex), so the name is unique among enabled ones.
CREATE UNIQUE INDEX users_agent_name ON users (workspace_id, lower(name))
    WHERE kind = 'app' AND disabled_at IS NULL;

-- People only; agents are users of their workspace.
CREATE TABLE members (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('owner', 'member')),
    joined_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX members_user ON members (user_id);

-- A reusable link until it is revoked or expires. Only the SHA-256 of the token is kept.
CREATE TABLE invites (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    created_by uuid NOT NULL REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);
CREATE INDEX invites_workspace ON invites (workspace_id);

CREATE TABLE teams (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    key text NOT NULL,
    name text NOT NULL,
    -- The last issue number given out; numbers are never reused.
    issue_counter int NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, key)
);

CREATE TABLE statuses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    team_id uuid NOT NULL REFERENCES teams ON DELETE CASCADE,
    name text NOT NULL,
    type text NOT NULL CHECK (type IN ('backlog', 'unstarted', 'started', 'completed', 'canceled')),
    -- 0..n-1 inside the team.
    position int NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX statuses_name ON statuses (team_id, lower(name));

CREATE TABLE labels (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX labels_name ON labels (workspace_id, lower(name));

CREATE TABLE projects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    name text NOT NULL,
    description text NOT NULL DEFAULT '',
    state text NOT NULL DEFAULT 'planned'
        CHECK (state IN ('planned', 'started', 'paused', 'completed', 'canceled')),
    lead_id uuid REFERENCES users ON DELETE SET NULL,
    target_date date,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
-- Agents find a project by name.
CREATE UNIQUE INDEX projects_name ON projects (workspace_id, lower(name));

CREATE TABLE issues (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    team_id uuid NOT NULL REFERENCES teams ON DELETE CASCADE,
    number int NOT NULL,
    title text NOT NULL,
    description text NOT NULL DEFAULT '',
    status_id uuid NOT NULL REFERENCES statuses,
    -- 0 none, 1 urgent, 2 high, 3 medium, 4 low.
    priority smallint NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 4),
    assignee_id uuid REFERENCES users ON DELETE SET NULL,
    creator_id uuid NOT NULL REFERENCES users,
    project_id uuid REFERENCES projects ON DELETE SET NULL,
    parent_id uuid REFERENCES issues ON DELETE SET NULL,
    due_date date,
    sort_order double precision NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    completed_at timestamptz,
    canceled_at timestamptz,
    UNIQUE (team_id, number)
);
CREATE INDEX issues_workspace ON issues (workspace_id);
CREATE INDEX issues_status ON issues (status_id, sort_order);
CREATE INDEX issues_parent ON issues (parent_id) WHERE parent_id IS NOT NULL;
CREATE INDEX issues_assignee ON issues (assignee_id) WHERE assignee_id IS NOT NULL;
CREATE INDEX issues_project ON issues (project_id) WHERE project_id IS NOT NULL;

CREATE TABLE issue_labels (
    issue_id uuid NOT NULL REFERENCES issues ON DELETE CASCADE,
    label_id uuid NOT NULL REFERENCES labels ON DELETE CASCADE,
    PRIMARY KEY (issue_id, label_id)
);
CREATE INDEX issue_labels_label ON issue_labels (label_id);

-- Replies are one level deep: parent_id always points to a root comment.
CREATE TABLE comments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    issue_id uuid NOT NULL REFERENCES issues ON DELETE CASCADE,
    parent_id uuid REFERENCES comments ON DELETE CASCADE,
    author_id uuid NOT NULL REFERENCES users,
    body text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    edited_at timestamptz
);
CREATE INDEX comments_issue ON comments (issue_id, created_at);
CREATE INDEX comments_parent ON comments (parent_id) WHERE parent_id IS NOT NULL;
-- The agent feed reads comments newer than a moment.
CREATE INDEX comments_time ON comments (created_at);

-- One row per changed field. seq keeps the order of rows written in one transaction.
CREATE TABLE activity (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    seq bigint GENERATED ALWAYS AS IDENTITY,
    issue_id uuid NOT NULL REFERENCES issues ON DELETE CASCADE,
    actor_id uuid NOT NULL REFERENCES users,
    kind text NOT NULL CHECK (kind IN ('created', 'title', 'description', 'status', 'priority',
        'assignee', 'labels', 'project', 'parent', 'due_date')),
    from_value text,
    to_value text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activity_issue ON activity (issue_id, created_at, seq);

-- Only the SHA-256 of a key is kept; prefix is what the owner sees in the list.
CREATE TABLE agent_keys (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    key_hash text NOT NULL UNIQUE,
    prefix text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    last_used_at timestamptz
);
CREATE INDEX agent_keys_user ON agent_keys (user_id);
