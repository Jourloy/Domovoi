-- Issues go by the team only. The way through the statuses is not a setting any more: the API lays it (`usual` in
-- `automation.rs`), one for the workspace, and what the owner chose in its steps moves to the team.

-- What waited for an agent named in a step stays with that agent.
UPDATE issues i SET assignee_id = w.agent_id
FROM projects p, workflow_steps w
WHERE p.id = i.project_id AND p.agents AND w.workspace_id = i.workspace_id AND w.status_id = i.status_id
  AND w.project_id IS NOT DISTINCT FROM (CASE WHEN p.own_path THEN p.id END)
  AND w.kind = 'work' AND w.who IS NULL AND i.assignee_id IS NULL AND i.role_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM videos v WHERE v.issue_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM models m WHERE m.issue_id = i.id)
  AND NOT EXISTS (SELECT 1 FROM project_builds b WHERE b.issue_id = i.id);

-- Evaluators named in the steps become checkers: of the workspace, and of a project whose own path had another one.
INSERT INTO roles (workspace_id, skill, name, hands)
SELECT DISTINCT ON (w.workspace_id) w.workspace_id, 'checker', 'Checker',
       jsonb_build_array(jsonb_build_object('agentId', COALESCE(w.agent_id, skilled(w.workspace_id, NULL, 'lead')), 'model', ''))
FROM workflow_steps w JOIN statuses s ON s.id = w.status_id
WHERE w.project_id IS NULL AND w.kind = 'review' AND w.who IS DISTINCT FROM 'checker'
  AND COALESCE(w.agent_id, skilled(w.workspace_id, NULL, 'lead')) IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM roles r WHERE r.workspace_id = w.workspace_id AND r.project_id IS NULL AND r.skill = 'checker')
ORDER BY w.workspace_id, s.position
ON CONFLICT DO NOTHING;
INSERT INTO roles (workspace_id, project_id, base_id, skill, name, summary, craft, instructions, hands)
SELECT DISTINCT ON (w.project_id) w.workspace_id, w.project_id, c.id, 'checker', COALESCE(c.name, 'Checker'),
       COALESCE(c.summary, ''), c.craft, COALESCE(c.instructions, ''),
       CASE WHEN w.agent_id IS NULL THEN c.hands ELSE jsonb_build_array(jsonb_build_object('agentId', w.agent_id, 'model', '')) END
FROM workflow_steps w
JOIN projects p ON p.id = w.project_id AND p.own_path
JOIN statuses s ON s.id = w.status_id
LEFT JOIN LATERAL (SELECT r.* FROM roles r WHERE r.workspace_id = w.workspace_id AND r.project_id IS NULL AND r.skill = 'checker'
                   ORDER BY r.created_at LIMIT 1) c ON true
WHERE w.kind = 'review' AND (w.agent_id IS NOT NULL OR c.id IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM roles r WHERE r.project_id = w.project_id AND r.skill = 'checker')
ORDER BY w.project_id, s.position
ON CONFLICT DO NOTHING;

-- The score below which work goes back is the checker's now, next to the one of a modeler.
UPDATE roles r SET auto_accept = w.review_rule, auto_threshold = w.review_threshold
FROM workflow_steps w
WHERE r.skill = 'checker' AND w.kind = 'review' AND w.workspace_id = r.workspace_id AND w.review_threshold IS NOT NULL
  AND w.project_id IS NOT DISTINCT FROM (SELECT p.id FROM projects p WHERE p.id = r.project_id AND p.own_path);

-- An issue passes by the councils that are gone.
UPDATE workflow_steps w SET to_id = c.to_id
FROM workflow_steps c
WHERE c.kind = 'council' AND c.project_id IS NULL AND w.project_id IS NULL AND w.workspace_id = c.workspace_id
  AND w.to_id = c.status_id AND w.kind <> 'council' AND w.status_id <> c.to_id;
DELETE FROM workflow_steps WHERE kind = 'council' OR project_id IS NOT NULL;

-- An agent's work went back to the step of that agent; every work step is for the team now, so the first one will do.
UPDATE workflow_steps w SET return_id = f.status_id
FROM (SELECT DISTINCT ON (k.workspace_id) k.workspace_id, k.status_id
      FROM workflow_steps k JOIN statuses s ON s.id = k.status_id WHERE k.kind = 'work'
      ORDER BY k.workspace_id, s.position) f
WHERE w.kind = 'review' AND w.agent_back AND f.workspace_id = w.workspace_id;

DROP FUNCTION step_agent;
ALTER TABLE projects DROP COLUMN own_path;
ALTER TABLE workflow_steps
    DROP COLUMN project_id, DROP COLUMN agent_id, DROP COLUMN who, DROP COLUMN member_ids, DROP COLUMN agent_back,
    DROP COLUMN review_threshold, DROP COLUMN review_rule, DROP COLUMN review_returns,
    -- A status starts one thing.
    ADD UNIQUE (workspace_id, status_id);

-- Whoever of the project's team a step falls to; for `work`, when an issue has nobody else (`performers`).
CREATE FUNCTION step_agent(kind text, workspace uuid, project uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT skilled($2, $3, CASE WHEN $1 = 'review' THEN 'checker' ELSE 'lead' END)
$$;
