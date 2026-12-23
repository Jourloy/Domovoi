-- Finished issues and reports go to the archive by themselves, projects when a person sends them. What has stayed there
-- long enough is deleted for good (`src/archive.rs`). One pair of terms takes the place of the term for reports alone.
ALTER TABLE workspaces
    ADD COLUMN archive_after int NOT NULL DEFAULT 7 CHECK (archive_after BETWEEN 1 AND 30),
    ADD COLUMN delete_after int NOT NULL DEFAULT 30 CHECK (delete_after BETWEEN 1 AND 180),
    DROP CONSTRAINT analysis_keep_whole,
    DROP COLUMN analysis_keep,
    DROP COLUMN analysis_keep_unit;

-- Issues of an archived project keep their own marks: the project hides them all. `restored_at` starts the terms anew.
ALTER TABLE projects ADD COLUMN archived_at timestamptz, ADD COLUMN restored_at timestamptz;
ALTER TABLE issues ADD COLUMN archived_at timestamptz, ADD COLUMN restored_at timestamptz;
ALTER TABLE idea_analyses ADD COLUMN archived_at timestamptz, ADD COLUMN restored_at timestamptz;
