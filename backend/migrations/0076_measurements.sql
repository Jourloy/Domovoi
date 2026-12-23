-- A measurement: the numbers of a project (src/measures.json) taken by one script, to see how they change. The issue that
-- asked for one can go to the archive and be deleted, the numbers stay with the project.
ALTER TABLE issues ADD COLUMN measure boolean NOT NULL DEFAULT false;

-- A schedule of measurements is a recurring issue without a status: its agent's one is found when the day comes.
ALTER TABLE recurrences
    ADD COLUMN measure boolean NOT NULL DEFAULT false,
    ALTER COLUMN status_id DROP NOT NULL,
    ADD CHECK (measure = (status_id IS NULL)),
    ADD CHECK (NOT measure OR project_id IS NOT NULL);
CREATE UNIQUE INDEX recurrences_measure ON recurrences (project_id) WHERE measure;

CREATE TABLE measurements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
    issue_id uuid UNIQUE REFERENCES issues ON DELETE SET NULL,
    agent_id uuid NOT NULL REFERENCES users,
    -- Where it was taken: the installation of the app, or the computer's row for an app that does not tell. Numbers of
    -- different computers are never compared, also when the computer itself is gone.
    computer uuid,
    computer_name text NOT NULL,
    -- The type of the project then: it says which metrics there were.
    type text NOT NULL,
    -- How the script is run and what it plays. A new scenario starts new lines: its numbers are not those of the old one.
    method text NOT NULL,
    scenario int NOT NULL,
    scenario_note text,
    commit_sha text NOT NULL,
    commit_subject text NOT NULL,
    -- Metric → why there is no number.
    skipped jsonb NOT NULL DEFAULT '{}',
    -- What is worse than the time before and which commit did it: [{ metric, commit?, before?, after?, note? }].
    culprits jsonb NOT NULL DEFAULT '[]',
    created_at timestamptz NOT NULL DEFAULT now(),
    -- NULL: the agent still looks for the commits.
    finished_at timestamptz
);
CREATE INDEX measurements_project ON measurements (project_id, created_at);
CREATE INDEX measurements_workspace ON measurements (workspace_id);
CREATE TRIGGER measurements_announce AFTER INSERT OR UPDATE OR DELETE ON measurements
    FOR EACH ROW EXECUTE FUNCTION announce_issue();

CREATE TABLE measurement_values (
    measurement_id uuid NOT NULL REFERENCES measurements ON DELETE CASCADE,
    metric text NOT NULL,
    samples double precision[] NOT NULL CHECK (cardinality(samples) > 0),
    PRIMARY KEY (measurement_id, metric)
);

-- What the next ones are also compared with, chosen by a person: a release, for one.
ALTER TABLE projects ADD COLUMN baseline_id uuid REFERENCES measurements ON DELETE SET NULL;
