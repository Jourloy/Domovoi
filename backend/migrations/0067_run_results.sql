-- What a run of an agent left on its issue. Apart from agent_runs, whose sums outlive the issue: subjects of commits
-- and names of files go together with it.
CREATE TABLE run_results (
    run_id uuid PRIMARY KEY REFERENCES agent_runs ON DELETE CASCADE,
    issue_id uuid NOT NULL REFERENCES issues ON DELETE CASCADE,
    -- The last comment the agent left there in this run.
    comment_id uuid REFERENCES comments ON DELETE SET NULL,
    -- NULL: the app does not know them.
    commits jsonb
);
CREATE INDEX run_results_issue ON run_results (issue_id);
CREATE INDEX run_results_comment ON run_results (comment_id);

-- The outcome comes a moment after the comment: open pages read the issue again.
CREATE TRIGGER run_results_announce AFTER INSERT ON run_results
    FOR EACH ROW EXECUTE FUNCTION announce_comment();
