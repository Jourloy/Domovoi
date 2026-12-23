-- A finished build is handed to people as an ordinary issue in review, with the demo text and files.
ALTER TABLE project_builds ADD COLUMN result_id uuid REFERENCES issues ON DELETE SET NULL;
