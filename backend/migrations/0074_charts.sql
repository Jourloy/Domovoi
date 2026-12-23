-- The scores of each assessment of a project, for its chart. The issue is archived and then deleted; what it came to is
-- still compared with the next assessment.
CREATE TABLE project_assessments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
    issue_id uuid REFERENCES issues ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    scores jsonb NOT NULL
);
CREATE INDEX project_assessments_project ON project_assessments (project_id, created_at);
INSERT INTO project_assessments (project_id, issue_id, created_at, scores)
SELECT i.project_id, i.id, m.created_at, m.report->'scores'
FROM comments m JOIN issues i ON i.id = m.issue_id
WHERE m.evaluation AND m.report->>'kind' = 'project' AND i.project_id IS NOT NULL;

-- How loaded a computer was in each minute of the last day (`src/pulse.rs`), in percent.
CREATE TABLE computer_pulse (
    computer_id uuid NOT NULL REFERENCES computers ON DELETE CASCADE,
    at timestamptz NOT NULL,
    cpu smallint NOT NULL,
    memory smallint NOT NULL,
    -- NULL: the system does not tell.
    gpu smallint,
    -- The heavy programs of agents at that minute: [{"job": "DOM-12", "program": "blender"}].
    programs jsonb NOT NULL,
    PRIMARY KEY (computer_id, at)
);
