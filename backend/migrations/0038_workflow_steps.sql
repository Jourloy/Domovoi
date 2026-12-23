-- The path of an issue: in a status, which agent takes it, what it does there and where it moves it. Steps without a
-- project make the common path; a project with own_path follows only its own steps.
CREATE TABLE workflow_steps (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    project_id uuid REFERENCES projects ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('groom', 'work', 'council', 'review')),
    status_id uuid NOT NULL REFERENCES statuses,
    -- Who grooms, works or reviews; the one who sums a council up.
    agent_id uuid NOT NULL REFERENCES users,
    member_ids uuid[] NOT NULL DEFAULT '{}',
    -- Work: where the app moves the issue as the agent starts; NULL — it stays where it is.
    progress_id uuid REFERENCES statuses,
    to_id uuid NOT NULL REFERENCES statuses,
    -- Review: where work below the project's bar goes. With agent_back an agent's work goes to the agent's step.
    return_id uuid REFERENCES statuses,
    agent_back boolean NOT NULL DEFAULT true,
    CHECK (kind <> 'review' OR return_id IS NOT NULL),
    CHECK (kind <> 'council' OR cardinality(member_ids) > 0),
    -- A status starts one thing in a path.
    UNIQUE NULLS NOT DISTINCT (workspace_id, project_id, status_id)
);

ALTER TABLE projects ADD COLUMN own_path boolean NOT NULL DEFAULT false;

-- The settings so far become the common path. Where two of them took the same status, the first below wins.
INSERT INTO workflow_steps (workspace_id, kind, status_id, agent_id, to_id, return_id)
SELECT workspace_id, 'review', review_status_id, review_agent_id, review_to_id, review_return_id
FROM automation
WHERE review_agent_id IS NOT NULL AND review_status_id IS NOT NULL AND review_to_id IS NOT NULL
  AND review_return_id IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO workflow_steps (workspace_id, kind, status_id, agent_id, to_id, member_ids)
SELECT * FROM (
    SELECT a.workspace_id, 'council', a.council_status_id, a.council_summarizer_id, a.council_to_id,
           ARRAY(SELECT s.agent_id FROM agent_settings s JOIN users u ON u.id = s.agent_id
                 WHERE u.workspace_id = a.workspace_id AND s.in_council AND u.disabled_at IS NULL
                 ORDER BY u.created_at, u.id) AS members
    FROM automation a
    WHERE a.council_status_id IS NOT NULL AND a.council_summarizer_id IS NOT NULL AND a.council_to_id IS NOT NULL
) council
WHERE cardinality(members) > 0
ON CONFLICT DO NOTHING;

INSERT INTO workflow_steps (workspace_id, kind, status_id, agent_id, to_id)
SELECT workspace_id, 'groom', groom_from_id, groom_agent_id, groom_to_id
FROM automation
WHERE groom_agent_id IS NOT NULL AND groom_from_id IS NOT NULL AND groom_to_id IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO workflow_steps (workspace_id, kind, status_id, agent_id, to_id)
SELECT DISTINCT ON (u.workspace_id, s.status_id) u.workspace_id, 'work', s.status_id, s.agent_id, a.after_testing_id
FROM agent_settings s
JOIN users u ON u.id = s.agent_id AND u.disabled_at IS NULL
JOIN automation a ON a.workspace_id = u.workspace_id
WHERE s.status_id IS NOT NULL AND s.status_id <> a.after_testing_id
ORDER BY u.workspace_id, s.status_id, s.enabled DESC, u.created_at, u.id
ON CONFLICT DO NOTHING;

ALTER TABLE automation
    DROP COLUMN after_testing_id,
    DROP COLUMN groom_agent_id, DROP COLUMN groom_from_id, DROP COLUMN groom_to_id,
    DROP COLUMN council_status_id, DROP COLUMN council_summarizer_id, DROP COLUMN council_to_id,
    DROP COLUMN review_agent_id, DROP COLUMN review_status_id, DROP COLUMN review_to_id, DROP COLUMN review_return_id;

ALTER TABLE agent_settings DROP COLUMN status_id, DROP COLUMN in_council;
