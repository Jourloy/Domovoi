-- A release of a project («Выпуски» in docs/api.md): one commit built and sent out by several computers, each for the systems
-- it can build. The commands are never here: a computer reads them from the project's own file at that commit.
CREATE TABLE shipments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
    creator_id uuid NOT NULL REFERENCES users,
    -- Where it goes: a Steam branch, for one. NULL when the project has only one place.
    channel text,
    commit_sha text NOT NULL,
    commit_subject text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shipments_project ON shipments (project_id, created_at);
CREATE INDEX shipments_workspace ON shipments (workspace_id);

CREATE TABLE shipment_targets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    shipment_id uuid NOT NULL REFERENCES shipments ON DELETE CASCADE,
    position smallint NOT NULL,
    name text NOT NULL,
    os text NOT NULL CHECK (os IN ('macos', 'windows', 'linux')),
    -- Starts once all the others are done and looks at what they have sent.
    final boolean NOT NULL,
    computer_id uuid REFERENCES computers ON DELETE SET NULL,
    -- approval: the owner has not allowed these commands on that computer yet.
    state text NOT NULL DEFAULT 'waiting'
        CHECK (state IN ('waiting', 'approval', 'running', 'done', 'failed', 'stopped')),
    -- What an app says of an earlier attempt is not taken.
    attempt int NOT NULL DEFAULT 1,
    -- The command that runs, from 1; 0 before the first one.
    step smallint NOT NULL DEFAULT 0,
    steps smallint NOT NULL DEFAULT 0,
    note text NOT NULL DEFAULT '',
    -- What the commands told of their result, such as the number of the build.
    outputs jsonb NOT NULL DEFAULT '{}',
    -- The end of what they printed.
    log text NOT NULL DEFAULT '',
    started_at timestamptz,
    finished_at timestamptz,
    UNIQUE (shipment_id, position)
);
CREATE INDEX shipment_targets_computer ON shipment_targets (computer_id);
