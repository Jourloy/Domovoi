ALTER TABLE project_builds
    DROP CONSTRAINT project_builds_stage_check,
    ADD CONSTRAINT project_builds_stage_check CHECK (stage IN
        ('analysis','analysis_review','references','references_review','planning','worker','building','review','demo','assets','done')),
    ALTER COLUMN artist_id DROP NOT NULL,
    ADD COLUMN analyst_id uuid REFERENCES users,
    ADD COLUMN market jsonb NOT NULL DEFAULT '[]',
    ADD COLUMN max_workers int NOT NULL DEFAULT 0 CHECK (max_workers BETWEEN 0 AND 6),
    ADD COLUMN task_workers uuid[] NOT NULL DEFAULT '{}',
    ADD COLUMN model_artist_id uuid REFERENCES users,
    ADD COLUMN modeler_id uuid REFERENCES users;

-- Existing plans have one task per worker. Legacy models stay with the agent who ordered them.
UPDATE project_builds SET max_workers = cardinality(workers),
    task_workers = CASE WHEN cardinality(tasks) > 0 THEN workers ELSE '{}' END,
    model_artist_id = CASE WHEN allow_models THEN artist_id END;
