-- Projects a person keeps at the top of the menu of the site, the same on every device of theirs.
CREATE TABLE project_pins (
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
    PRIMARY KEY (user_id, project_id)
);
CREATE INDEX project_pins_project ON project_pins (project_id);
