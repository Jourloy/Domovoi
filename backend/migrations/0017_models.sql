-- A 3D model is an issue of its own kind, like a video: it goes through fixed stages. An agent draws references and a
-- person accepts them, then an agent builds the model by them in Blender, a person accepts it, and the agent saves it
-- in the project.
CREATE TABLE model_workflows (
    project_id uuid PRIMARY KEY REFERENCES projects ON DELETE CASCADE,
    -- Gives the models their numbers.
    team_id uuid NOT NULL REFERENCES teams
);

-- Who draws and who builds, and how it is done in this project. Who builds the model also saves it.
CREATE TABLE model_stages (
    project_id uuid NOT NULL REFERENCES model_workflows ON DELETE CASCADE,
    stage text NOT NULL CHECK (stage IN ('references', 'modeling')),
    assignee_id uuid REFERENCES users ON DELETE SET NULL,
    instructions text NOT NULL DEFAULT '',
    PRIMARY KEY (project_id, stage)
);

CREATE TABLE models (
    issue_id uuid PRIMARY KEY REFERENCES issues ON DELETE CASCADE,
    stage text NOT NULL DEFAULT 'idea'
        CHECK (stage IN ('idea', 'references', 'references_review', 'modeling', 'model_review', 'saving', 'saved')),
    stage_at timestamptz NOT NULL DEFAULT now()
);

-- What an agent has shown: the references or the model. A Markdown text that names files of the issue.
CREATE TABLE model_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    issue_id uuid NOT NULL REFERENCES models ON DELETE CASCADE,
    stage text NOT NULL CHECK (stage IN ('references', 'modeling')),
    number int NOT NULL,
    author_id uuid NOT NULL REFERENCES users,
    body text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (issue_id, stage, number)
);

-- The files of the stages of models are kept next to those of videos: the names of the stages differ.
ALTER TABLE video_stage_files DROP CONSTRAINT video_stage_files_stage_check;
ALTER TABLE video_stage_files ADD CONSTRAINT video_stage_files_stage_check
    CHECK (stage IN ('brief', 'brief_review', 'production', 'review', 'publication', 'references', 'modeling'));
