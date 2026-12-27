-- The branches of a project as the folder of a computer has them ("Branches" in docs/api.md): names, times and subjects of
-- commits, never what is in the files. The app replaces its row when something has moved.
CREATE TABLE project_branches (
    project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
    computer_id uuid NOT NULL REFERENCES computers ON DELETE CASCADE,
    report jsonb NOT NULL,
    PRIMARY KEY (project_id, computer_id)
);
CREATE INDEX project_branches_computer ON project_branches (computer_id);
