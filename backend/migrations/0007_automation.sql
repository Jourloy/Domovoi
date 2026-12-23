-- How agents work in a workspace. The tray app used to keep this on its computer; now it reads it here and reports what
-- it has got. No row: nobody has set it up yet.
CREATE TABLE automation (
    workspace_id uuid PRIMARY KEY REFERENCES workspaces ON DELETE CASCADE,
    -- The team whose issues agents take; every status below is one of its statuses.
    team_id uuid NOT NULL REFERENCES teams,
    paused boolean NOT NULL DEFAULT false,
    max_parallel int NOT NULL CHECK (max_parallel BETWEEN 1 AND 10),
    -- NULL: no limit.
    max_per_project int CHECK (max_per_project BETWEEN 1 AND 10),
    max_runs_per_day int CHECK (max_runs_per_day BETWEEN 1 AND 500),
    -- Where an agent moves an issue once its work is tested.
    after_testing_id uuid NOT NULL REFERENCES statuses,
    -- Without an agent nobody grooms the backlog, without a status there is no council.
    groom_agent_id uuid REFERENCES users,
    groom_from_id uuid REFERENCES statuses,
    groom_to_id uuid REFERENCES statuses,
    council_status_id uuid REFERENCES statuses,
    council_summarizer_id uuid REFERENCES users,
    council_to_id uuid REFERENCES statuses
);

-- Empty model, effort and mode: the app's own default.
CREATE TABLE agent_settings (
    agent_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    enabled boolean NOT NULL,
    status_id uuid REFERENCES statuses,
    model text NOT NULL,
    effort text NOT NULL,
    mode text NOT NULL,
    in_council boolean NOT NULL
);

-- Whether agents take the project's issues and videos.
ALTER TABLE projects ADD COLUMN agents boolean NOT NULL DEFAULT false;

-- What the tray app last told about its computer.
CREATE TABLE computers (
    workspace_id uuid PRIMARY KEY REFERENCES workspaces ON DELETE CASCADE,
    report jsonb NOT NULL,
    reported_at timestamptz NOT NULL DEFAULT now()
);
