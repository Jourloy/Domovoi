ALTER TABLE projects DROP CONSTRAINT projects_type_check;
ALTER TABLE projects ADD CONSTRAINT projects_type_check CHECK (type IN ('game', 'app', 'site', 'other'));

-- One build per new project. The underlying issue owns its files, comments and activity.
CREATE TABLE project_builds (
    issue_id uuid PRIMARY KEY REFERENCES issues ON DELETE CASCADE,
    project_id uuid NOT NULL UNIQUE REFERENCES projects ON DELETE CASCADE,
    stage text NOT NULL DEFAULT 'references' CHECK (stage IN
        ('references','references_review','planning','worker','building','review','demo','assets','done')),
    stage_at timestamptz NOT NULL DEFAULT now(),
    revision int NOT NULL DEFAULT 1,
    assignee_id uuid REFERENCES users,
    artist_id uuid NOT NULL REFERENCES users,
    builder_id uuid NOT NULL REFERENCES users,
    reviewer_id uuid REFERENCES users,
    workers uuid[] NOT NULL,
    allow_models boolean NOT NULL,
    reference_ids uuid[] NOT NULL DEFAULT '{}',
    feedback text NOT NULL DEFAULT '',
    tasks text[] NOT NULL DEFAULT '{}',
    results text[] NOT NULL DEFAULT '{}',
    review_notes text NOT NULL DEFAULT '',
    returns int NOT NULL DEFAULT 0,
    summary text NOT NULL DEFAULT '',
    demo_ids uuid[] NOT NULL DEFAULT '{}',
    resume_stage text
);

-- Only models ordered from an active build take the short path. Ordinary models keep their own workflow.
ALTER TABLE models ADD COLUMN build_id uuid REFERENCES project_builds ON DELETE RESTRICT;
CREATE INDEX models_build ON models(build_id) WHERE build_id IS NOT NULL;
