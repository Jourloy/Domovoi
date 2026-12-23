-- A completed draft can belong to one report instead of an issue.
ALTER TABLE attachments
    ADD COLUMN analysis_id uuid REFERENCES idea_analyses ON DELETE CASCADE,
    DROP CONSTRAINT attachments_owner,
    ADD CONSTRAINT attachments_owner CHECK (num_nonnulls(issue_id, workspace_id, analysis_id) = 1);
CREATE INDEX attachments_analysis ON attachments (analysis_id) WHERE analysis_id IS NOT NULL;

ALTER TABLE project_builds
    DROP CONSTRAINT project_builds_analysis_id_fkey,
    ADD FOREIGN KEY (analysis_id) REFERENCES idea_analyses ON DELETE SET NULL;
CREATE TRIGGER analyses_removed AFTER DELETE ON idea_analyses
    FOR EACH ROW EXECUTE FUNCTION announce_issue();
