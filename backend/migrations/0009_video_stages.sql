-- Any stage of a project can be switched off: its videos go past it.
ALTER TABLE video_stages ADD enabled boolean NOT NULL DEFAULT true;
UPDATE video_stages s SET enabled = w.brief_review
    FROM video_workflows w WHERE w.project_id = s.project_id AND s.stage = 'brief_review';
ALTER TABLE video_workflows DROP COLUMN brief_review;

-- A file that whoever works on the stage has to take into account, in the bucket under videos/. It is uploaded before
-- the workflow is saved, so until then it has no stage. Until the upload is complete, upload_id is set.
CREATE TABLE video_stage_files (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
    stage text CHECK (stage IN ('brief', 'brief_review', 'production', 'review', 'publication')),
    file_name text NOT NULL,
    file_key text NOT NULL,
    size bigint NOT NULL,
    upload_id text,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (stage IS NULL OR upload_id IS NULL)
);
CREATE INDEX video_stage_files_project ON video_stage_files (project_id, stage, created_at);
CREATE TRIGGER video_stage_files_removed AFTER DELETE ON video_stage_files
    FOR EACH ROW EXECUTE FUNCTION remember_removed_file();
