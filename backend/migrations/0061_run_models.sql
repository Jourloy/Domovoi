-- The model a run worked on, as the CLI names it. NULL: a run of an app that did not tell it yet.
ALTER TABLE agent_runs ADD COLUMN model text CHECK (model <> '');
-- The scores of an evaluation belong to the run before it: found by issue.
CREATE INDEX agent_runs_issue ON agent_runs (workspace_id, issue, started_at);
