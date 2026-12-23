-- A file sent while its issue is still being written has only the workspace. Creating the issue with a description
-- that names the file gives it to the issue; `storage::sweep` removes the ones no issue took.
ALTER TABLE attachments
    ALTER COLUMN issue_id DROP NOT NULL,
    ADD COLUMN workspace_id uuid REFERENCES workspaces ON DELETE CASCADE,
    ADD CONSTRAINT attachments_owner CHECK ((issue_id IS NULL) <> (workspace_id IS NULL));
CREATE INDEX attachments_drafts ON attachments (workspace_id) WHERE issue_id IS NULL;
