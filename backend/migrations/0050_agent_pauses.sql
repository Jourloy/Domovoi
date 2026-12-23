-- Pauses of agent work: of everything, of a project, of a kind of work or of one issue. The pause of everything,
-- which had been a flag of the settings, moves here.
CREATE TABLE agent_pauses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES automation ON DELETE CASCADE,
    project_id uuid REFERENCES projects ON DELETE CASCADE,
    work text CHECK (work IN ('issues','videos','models','assets','builds','analyses')),
    issue_id uuid REFERENCES issues ON DELETE CASCADE,
    -- Runs started before the pause are stopped; otherwise they finish.
    stop boolean NOT NULL,
    -- NULL: until somebody resumes it.
    until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (num_nonnulls(project_id, work, issue_id) <= 1),
    UNIQUE NULLS NOT DISTINCT (workspace_id, project_id, work, issue_id)
);

INSERT INTO agent_pauses (workspace_id, stop) SELECT workspace_id, false FROM automation WHERE paused;
ALTER TABLE automation DROP COLUMN paused;
