-- A finished idea points to its original market report. Neither report can be edited.
ALTER TABLE project_builds
    ADD COLUMN analysis_id uuid REFERENCES idea_analyses,
    ADD CONSTRAINT build_analysis_once CHECK (analysis_id IS NULL OR analyst_id IS NULL);
