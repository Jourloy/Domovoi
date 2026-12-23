-- A file of an issue, in the bucket under attachments/. The description or a comment shows it where its text says
-- "attachment:<id>". Until the upload is complete, upload_id is set.
CREATE TABLE attachments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    issue_id uuid NOT NULL REFERENCES issues ON DELETE CASCADE,
    author_id uuid NOT NULL REFERENCES users,
    file_name text NOT NULL,
    file_key text NOT NULL,
    content_type text NOT NULL,
    size bigint NOT NULL,
    upload_id text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attachments_issue ON attachments (issue_id, created_at);

-- Files whose rows are gone, by themselves or with their issue: `storage::sweep` removes them from the bucket.
CREATE TABLE removed_files (
    key text PRIMARY KEY,
    upload_id text
);
CREATE FUNCTION remember_removed_file() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO removed_files (key, upload_id) VALUES (OLD.file_key, OLD.upload_id);
    RETURN NULL;
END $$;
CREATE TRIGGER attachments_removed AFTER DELETE ON attachments
    FOR EACH ROW EXECUTE FUNCTION remember_removed_file();
CREATE TRIGGER video_versions_removed AFTER DELETE ON video_versions
    FOR EACH ROW EXECUTE FUNCTION remember_removed_file();
