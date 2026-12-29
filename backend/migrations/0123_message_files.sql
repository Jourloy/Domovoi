-- A file sent with a letter belongs to the message: what was sent stays as long as the message does.
ALTER TABLE attachments
    ADD COLUMN message_id uuid REFERENCES messages ON DELETE CASCADE,
    DROP CONSTRAINT attachments_owner,
    ADD CONSTRAINT attachments_owner CHECK (num_nonnulls(issue_id, workspace_id, analysis_id, message_id) = 1);
CREATE INDEX attachments_message ON attachments (message_id) WHERE message_id IS NOT NULL;
