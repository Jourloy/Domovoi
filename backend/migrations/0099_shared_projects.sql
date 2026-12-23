-- Several computers work on one project ("A project on several computers" in docs/api.md): the one in `projects.computer_id`,
-- or the main one, comes first, these help it.
CREATE TABLE project_helpers (
    project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
    computer_id uuid NOT NULL REFERENCES computers ON DELETE CASCADE,
    PRIMARY KEY (project_id, computer_id)
);
CREATE INDEX project_helpers_computer ON project_helpers (computer_id);

-- Where the work on an issue is: its commits and the conversation with the agent. It goes on there.
CREATE TABLE issue_homes (
    issue_id uuid PRIMARY KEY REFERENCES issues ON DELETE CASCADE,
    computer_id uuid NOT NULL REFERENCES computers ON DELETE CASCADE
);
CREATE INDEX issue_homes_computer ON issue_homes (computer_id);

-- Until now one computer did all the work of a project.
INSERT INTO issue_homes (issue_id, computer_id)
SELECT DISTINCT i.id, COALESCE(p.computer_id, main_computer(i.workspace_id))
FROM agent_runs r JOIN workspaces w ON w.id = r.workspace_id
JOIN issues i ON i.workspace_id = w.id AND w.key || '-' || i.number = split_part(r.issue, '#', 1)
JOIN projects p ON p.id = i.project_id
WHERE r.kind IN ('work', 'comment', 'video', 'model') AND COALESCE(p.computer_id, main_computer(i.workspace_id)) IS NOT NULL;

CREATE FUNCTION first_computer(project uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT COALESCE(computer_id, main_computer(workspace_id)) FROM projects WHERE id = project
$$;

-- Helpers join in only when their app and that of the first computer take leases, or both would do the same work, and only
-- once the project is created: until then it may have no server to share it through.
CREATE FUNCTION works_on(project uuid, computer uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT first_computer(project) IS NOT DISTINCT FROM computer OR (
        EXISTS (SELECT 1 FROM project_helpers h WHERE h.project_id = project AND h.computer_id = computer)
        AND NOT EXISTS (SELECT 1 FROM project_builds b WHERE b.project_id = project AND b.stage <> 'done')
        AND NOT EXISTS (SELECT 1 FROM computers c WHERE c.id IN (computer, first_computer(project))
                        AND NOT COALESCE((c.report->>'leases')::boolean, false)))
$$;
