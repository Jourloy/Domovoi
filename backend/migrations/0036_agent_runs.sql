-- Who gave out an agent key: the runs made with it count as that person's. Keys given out before this was kept go to
-- the first owner of the workspace.
ALTER TABLE agent_keys ADD COLUMN created_by uuid REFERENCES users ON DELETE SET NULL;
UPDATE agent_keys k SET created_by = (
    SELECT m.user_id FROM users a JOIN members m ON m.workspace_id = a.workspace_id
    WHERE a.id = k.user_id AND m.role = 'owner' ORDER BY m.joined_at, m.user_id LIMIT 1
);

-- What the tray app did: one row a run of an agent CLI, for the statistics of the site. The app sends its history,
-- so a run that comes twice is the same row.
CREATE TABLE agent_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    agent_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    person_id uuid REFERENCES users ON DELETE SET NULL,
    project_id uuid REFERENCES projects ON DELETE SET NULL,
    -- DOM-12, DOM-12#2 for a part of a 3D model.
    issue text NOT NULL,
    -- work, groom, comment, council, summary, video, model, build, evaluation.
    kind text NOT NULL,
    started_at timestamptz NOT NULL,
    ended_at timestamptz NOT NULL,
    ok boolean NOT NULL,
    tokens bigint NOT NULL CHECK (tokens >= 0),
    UNIQUE (agent_id, issue, started_at)
);
CREATE INDEX agent_runs_workspace ON agent_runs (workspace_id, started_at);
CREATE INDEX agent_runs_person ON agent_runs (person_id, started_at);
