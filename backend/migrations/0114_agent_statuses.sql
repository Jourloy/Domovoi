-- An agent takes issues only from a status of its own ("Statuses" in docs/api.md): moving an issue there gives it to the agent,
-- and nobody takes anything from Todo. The API makes, renames and removes these statuses together with their agents.
ALTER TABLE statuses ADD COLUMN agent_id uuid UNIQUE REFERENCES users;

-- Statuses that bear the names of agents were theirs before; the agents left without one get a new status after the others
-- of its type.
UPDATE statuses s SET agent_id = u.id
FROM users u
WHERE u.workspace_id = s.workspace_id AND u.kind = 'app' AND u.disabled_at IS NULL AND s.type = 'unstarted'
  AND lower(s.name) = lower(u.name);
DO $$
DECLARE
    agent record;
    place int;
    title text;
    n int;
BEGIN
    FOR agent IN
        SELECT u.id, u.workspace_id, u.name FROM users u
        WHERE u.kind = 'app' AND u.disabled_at IS NULL AND u.workspace_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM statuses s WHERE s.agent_id = u.id)
        ORDER BY u.created_at, u.id
    LOOP
        title := left(agent.name, 40);
        n := 2;
        WHILE EXISTS (SELECT 1 FROM statuses s WHERE s.workspace_id = agent.workspace_id AND lower(s.name) = lower(title)) LOOP
            title := left(agent.name, 36) || ' ' || n;
            n := n + 1;
        END LOOP;
        SELECT max(position) + 1 INTO place FROM statuses WHERE workspace_id = agent.workspace_id AND type = 'unstarted';
        UPDATE statuses SET position = position + 1 WHERE workspace_id = agent.workspace_id AND position >= place;
        INSERT INTO statuses (workspace_id, name, type, position, agent_id)
        VALUES (agent.workspace_id, title, 'unstarted', place, agent.id);
    END LOOP;
END $$;
-- A workspace keeps a status to wait in that starts nobody.
INSERT INTO statuses (workspace_id, name, type, position)
SELECT w.id, 'Todo', 'unstarted', (SELECT max(position) + 1 FROM statuses WHERE workspace_id = w.id)
FROM workspaces w
WHERE NOT EXISTS (SELECT 1 FROM statuses s WHERE s.workspace_id = w.id AND s.type = 'unstarted' AND s.agent_id IS NULL)
ON CONFLICT DO NOTHING;

-- Every status of an agent has the step for work that Todo had; what is written up or sent back waits for a person.
CREATE TEMP TABLE ways ON COMMIT DROP AS
SELECT DISTINCT ON (w.workspace_id) w.workspace_id, w.progress_id,
       CASE WHEN t.agent_id IS NULL THEN w.to_id
            ELSE (SELECT id FROM statuses WHERE workspace_id = w.workspace_id AND type = 'completed' ORDER BY position LIMIT 1)
       END AS to_id,
       (SELECT id FROM statuses WHERE workspace_id = w.workspace_id AND type = 'unstarted' AND agent_id IS NULL
        ORDER BY lower(name) <> 'todo', position LIMIT 1) AS waits_id
FROM workflow_steps w JOIN statuses s ON s.id = w.status_id JOIN statuses t ON t.id = w.to_id
WHERE w.kind = 'work'
ORDER BY w.workspace_id, s.position;
DELETE FROM workflow_steps w USING statuses s WHERE s.id = w.status_id AND (w.kind = 'work' OR s.agent_id IS NOT NULL);
INSERT INTO workflow_steps (workspace_id, kind, status_id, progress_id, to_id)
SELECT s.workspace_id, 'work', s.id, w.progress_id, w.to_id
FROM statuses s JOIN ways w ON w.workspace_id = s.workspace_id
WHERE s.agent_id IS NOT NULL;
UPDATE workflow_steps w SET to_id = y.waits_id
FROM ways y, statuses s
WHERE w.kind = 'groom' AND y.workspace_id = w.workspace_id AND s.id = w.to_id AND s.agent_id IS NOT NULL;
UPDATE workflow_steps w SET return_id = y.waits_id
FROM ways y, statuses s
WHERE w.kind = 'review' AND y.workspace_id = w.workspace_id AND s.id = w.return_id AND s.agent_id IS NOT NULL;

-- Work that was cut short is picked up by the name of the status it was taken from.
UPDATE issue_homes h SET unfinished = s.name
FROM issues i JOIN statuses s ON s.agent_id = i.assignee_id
WHERE i.id = h.issue_id AND h.unfinished IS NOT NULL;

-- Whether the agent takes issues in the project: the project is open to agents, the agent is on, and its program is on a
-- computer of the project, once one has said what it has.
CREATE FUNCTION takes(project uuid, agent uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
    WITH c AS (
        SELECT c.report FROM computers c JOIN projects p ON p.workspace_id = c.workspace_id
        WHERE p.id = $1 AND c.reported_at IS NOT NULL AND works_on(p.id, c.id)
    )
    SELECT EXISTS (
        SELECT 1 FROM projects p
        JOIN users u ON u.id = $2 AND u.workspace_id = p.workspace_id AND u.kind = 'app' AND u.disabled_at IS NULL
        JOIN agent_settings s ON s.agent_id = u.id AND s.enabled
        WHERE p.id = $1 AND p.agents AND p.archived_at IS NULL
    ) AND (NOT EXISTS (SELECT 1 FROM c) OR EXISTS (
        SELECT 1 FROM c WHERE c.report -> 'agents' @> jsonb_build_array(jsonb_build_object('id', $2, 'installed', true))))
$$;

-- As before, but in a status of an agent the issue is for that agent alone.
CREATE OR REPLACE FUNCTION performers(issue uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
    WITH i AS (
        SELECT i.workspace_id, i.project_id, i.number, COALESCE(s.agent_id, i.assignee_id) AS assignee_id, i.role_id,
               CASE WHEN s.agent_id IS NULL THEN u.kind ELSE 'app' END AS kind, s.agent_id IS NOT NULL AS own
        FROM issues i JOIN statuses s ON s.id = i.status_id LEFT JOIN users u ON u.id = i.assignee_id WHERE i.id = $1
    ), r AS (
        SELECT COALESCE(t.base_id, t.id) AS id, t.hands, t.skill, i.number, i.assignee_id
        FROM i, team(i.workspace_id, i.project_id) t
        WHERE t.enabled AND t.hands <> '[]' AND (COALESCE(t.base_id, t.id) = i.role_id OR t.skill = 'lead')
        ORDER BY t.skill = 'lead' LIMIT 1
    ), h AS (
        SELECT (x.hand ->> 'agentId')::uuid AS agent, x.hand ->> 'model' AS model, r.id AS role, r.skill = 'lead' AS lead,
               (x.hand ->> 'agentId')::uuid IS NOT DISTINCT FROM r.assignee_id AS given,
               (x.n - 1 - r.number % jsonb_array_length(r.hands) + jsonb_array_length(r.hands))
                   % jsonb_array_length(r.hands) AS turn
        FROM r, jsonb_array_elements(r.hands) WITH ORDINALITY AS x(hand, n)
    ), chosen AS (
        SELECT h.agent, h.model, h.role, h.given, h.turn FROM h, i
        WHERE i.kind IS DISTINCT FROM 'human' AND (i.assignee_id IS NULL OR EXISTS (SELECT 1 FROM h WHERE given))
          AND (h.given OR NOT i.own)
        UNION ALL
        SELECT i.assignee_id, '', NULL, true, 0 FROM i
        WHERE i.kind = 'app' AND NOT EXISTS (SELECT 1 FROM h WHERE given)
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', agent, 'model', COALESCE(model, ''), 'roleId', role)
                              ORDER BY given DESC, turn), '[]')
    FROM chosen
$$;
