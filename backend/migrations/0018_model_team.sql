-- A 3D model may be made by several agents: one splits the work into parts, others make them at the same time, and the
-- builder puts them together. Another agent may compare the model with its references before a person sees it.
ALTER TABLE model_stages DROP CONSTRAINT model_stages_stage_check;
ALTER TABLE model_stages ADD CONSTRAINT model_stages_stage_check
    CHECK (stage IN ('references', 'planning', 'modeling', 'model_check'));
-- What the agent of the stage runs on; empty is what is set for the agent itself.
ALTER TABLE model_stages ADD COLUMN model text NOT NULL DEFAULT '';

-- Who makes the parts. The same agent may be here twice: then it makes two parts at once.
CREATE TABLE model_workers (
    project_id uuid NOT NULL REFERENCES model_workflows ON DELETE CASCADE,
    number int NOT NULL,
    agent_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    model text NOT NULL DEFAULT '',
    PRIMARY KEY (project_id, number)
);

ALTER TABLE models DROP CONSTRAINT models_stage_check;
ALTER TABLE models ADD CONSTRAINT models_stage_check
    CHECK (stage IN ('idea', 'references', 'references_review', 'planning', 'parts', 'modeling', 'model_check',
                     'model_review', 'saving', 'saved'));
-- The stage where a person last decided something: that decision can be taken back.
ALTER TABLE models ADD COLUMN sent_from text;
ALTER TABLE models ADD COLUMN undone_at timestamptz;
-- How many times an agent has sent the model back since then.
ALTER TABLE models ADD COLUMN check_returns int NOT NULL DEFAULT 0;
UPDATE models SET sent_from = CASE stage WHEN 'references' THEN 'idea' WHEN 'modeling' THEN 'references_review'
                                         WHEN 'saving' THEN 'model_review' WHEN 'saved' THEN 'model_review' END;

-- The parts of the current round of work. Who makes one is kept here: the settings may change meanwhile.
CREATE TABLE model_parts (
    issue_id uuid NOT NULL REFERENCES models ON DELETE CASCADE,
    number int NOT NULL,
    worker int NOT NULL,
    assignee_id uuid REFERENCES users ON DELETE SET NULL,
    model text NOT NULL,
    title text NOT NULL,
    task text NOT NULL,
    -- Markdown that names files of the issue.
    result text,
    done_at timestamptz,
    PRIMARY KEY (issue_id, number)
);

ALTER TABLE video_stage_files DROP CONSTRAINT video_stage_files_stage_check;
ALTER TABLE video_stage_files ADD CONSTRAINT video_stage_files_stage_check
    CHECK (stage IN ('brief', 'brief_review', 'production', 'review', 'publication',
                     'references', 'planning', 'modeling', 'model_check'));
