-- References have an agent of their own: a project can have them drawn without setting up 3D models.
ALTER TABLE model_stages DROP CONSTRAINT model_stages_project_id_fkey;
ALTER TABLE model_stages ADD CONSTRAINT model_stages_project_id_fkey
    FOREIGN KEY (project_id) REFERENCES projects ON DELETE CASCADE;
ALTER TABLE model_stages DROP CONSTRAINT model_stages_stage_check;
ALTER TABLE model_stages ADD CONSTRAINT model_stages_stage_check
    CHECK (stage IN ('reference', 'references', 'planning', 'modeling', 'model_check'));
-- Until now the artist of the models drew them, so the work already given goes on with the same agent.
INSERT INTO model_stages (project_id, stage, assignee_id, instructions, model)
    SELECT project_id, 'reference', assignee_id, instructions, model FROM model_stages WHERE stage = 'references';

-- 0025 left the stages of models out, and no file could be attached to them since.
ALTER TABLE video_stage_files DROP CONSTRAINT video_stage_files_stage_check;
ALTER TABLE video_stage_files ADD CONSTRAINT video_stage_files_stage_check
    CHECK (stage IN ('brief', 'brief_review', 'production', 'video_check', 'review', 'localization', 'publication',
                     'reference', 'references', 'planning', 'modeling', 'model_check'));
