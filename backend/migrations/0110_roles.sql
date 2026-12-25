-- The team of agents ("Team" in docs/api.md): the lead, who writes issues up and does what nobody else is meant for, and
-- roles for the rest. A row without a project is of the whole workspace; a project may have roles of its own and its own
-- version (base_id) of a role of the workspace.
CREATE TABLE roles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    project_id uuid REFERENCES projects ON DELETE CASCADE,
    base_id uuid REFERENCES roles ON DELETE CASCADE,
    -- What it can do for Domovoi: which work comes to it by itself. A custom role gets only what is given to it.
    skill text NOT NULL
        CHECK (skill IN ('lead', 'artist', 'modeller', 'animator', 'checker', 'developer', 'sound', 'writer', 'custom')),
    name text NOT NULL,
    -- When to give work to it: the lead chooses by these words.
    summary text NOT NULL DEFAULT '',
    -- How it works. NULL: the standard text of the skill, backend/src/roles/, which changes with the server.
    craft text,
    instructions text NOT NULL DEFAULT '',
    enabled boolean NOT NULL DEFAULT true,
    -- Who does the work: [{"agentId", "model"}], the first one first.
    hands jsonb NOT NULL DEFAULT '[]',
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK (base_id IS NULL OR project_id IS NOT NULL),
    UNIQUE (project_id, base_id)
);
CREATE INDEX roles_workspace ON roles (workspace_id);
CREATE UNIQUE INDEX roles_name ON roles (workspace_id, project_id, lower(name)) NULLS NOT DISTINCT;
CREATE UNIQUE INDEX roles_lead ON roles (workspace_id, project_id) NULLS NOT DISTINCT WHERE skill = 'lead';

-- Everyone who works in a project (NULL: outside of projects): its own roles and those of the workspace it has no version of.
CREATE FUNCTION team(workspace uuid, project uuid) RETURNS SETOF roles LANGUAGE sql STABLE AS $$
    SELECT r.* FROM roles r
    WHERE r.workspace_id = $1 AND (r.project_id = $2 OR r.project_id IS NULL AND NOT EXISTS (
        SELECT 1 FROM roles o
        WHERE o.project_id = $2 AND (o.base_id = r.id OR o.skill = 'lead' AND r.skill = 'lead')))
$$;

-- The first agent of the first role with the skill.
CREATE FUNCTION skilled(workspace uuid, project uuid, skill text) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT (r.hands -> 0 ->> 'agentId')::uuid FROM team($1, $2) r
    WHERE r.skill = $3 AND r.enabled AND r.hands <> '[]'
    ORDER BY r.project_id NULLS LAST, r.created_at, r.id LIMIT 1
$$;

-- A step of the path is taken by the agent named in it, or by whoever in the team it is for. `performer` is chosen issue by
-- issue (performers); an app before the team hears of the lead there.
ALTER TABLE workflow_steps
    ALTER COLUMN agent_id DROP NOT NULL,
    ADD COLUMN who text CHECK (who IN ('lead', 'performer', 'checker')),
    ADD CHECK (agent_id IS NOT NULL OR who IS NOT NULL);
CREATE FUNCTION step_agent(who text, agent uuid, workspace uuid, project uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN $1 IS NULL THEN $2 WHEN $1 = 'checker' THEN skilled($3, $4, 'checker') ELSE skilled($3, $4, 'lead') END
$$;

-- The role of an issue as the workspace knows it: the version of a project goes by the id of what it is made from.
ALTER TABLE issues ADD COLUMN role_id uuid REFERENCES roles ON DELETE SET NULL;
CREATE INDEX issues_role ON issues (role_id) WHERE role_id IS NOT NULL;
ALTER TABLE recurrences ADD COLUMN role_id uuid REFERENCES roles ON DELETE SET NULL;
ALTER TABLE activity DROP CONSTRAINT activity_kind_check;
ALTER TABLE activity ADD CONSTRAINT activity_kind_check CHECK (kind IN ('created', 'title', 'description', 'status',
    'priority', 'assignee', 'labels', 'project', 'parent', 'due_date', 'stage', 'version', 'light', 'blockers', 'requires', 'role'));

-- Who may do an issue, the best first: [{"id", "model", "roleId"}]. The agent it was given to, then those of its role by
-- turns, or the lead when it has neither. An issue given to a person waits for that person.
CREATE FUNCTION performers(issue uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
    WITH i AS (
        SELECT i.workspace_id, i.project_id, i.number, i.assignee_id, i.role_id, u.kind
        FROM issues i LEFT JOIN users u ON u.id = i.assignee_id WHERE i.id = $1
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
        UNION ALL
        SELECT i.assignee_id, '', NULL, true, 0 FROM i
        WHERE i.kind = 'app' AND NOT EXISTS (SELECT 1 FROM h WHERE given)
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', agent, 'model', COALESCE(model, ''), 'roleId', role)
                              ORDER BY given DESC, turn), '[]')
    FROM chosen
$$;

-- Whoever has been writing issues up so far leads the workspace; where nobody has, the first agent that takes work does.
-- Paths stay as they are, step by step with the agents named in them, until the owner lets them go by the team.
INSERT INTO roles (workspace_id, skill, name, hands)
SELECT DISTINCT ON (w.workspace_id) w.workspace_id, 'lead', 'Lead',
       jsonb_build_array(jsonb_build_object('agentId', w.agent_id, 'model', ''))
FROM workflow_steps w JOIN statuses s ON s.id = w.status_id
WHERE w.project_id IS NULL AND w.kind IN ('groom', 'work')
ORDER BY w.workspace_id, w.kind = 'work', s.position;
INSERT INTO roles (workspace_id, project_id, base_id, skill, name, hands)
SELECT x.workspace_id, x.project_id, l.id, 'lead', 'Lead',
       jsonb_build_array(jsonb_build_object('agentId', x.agent_id, 'model', ''))
FROM (SELECT DISTINCT ON (w.project_id) w.workspace_id, w.project_id, w.agent_id
      FROM workflow_steps w JOIN statuses s ON s.id = w.status_id JOIN projects p ON p.id = w.project_id AND p.own_path
      WHERE w.kind IN ('groom', 'work')
      ORDER BY w.project_id, w.kind = 'work', s.position) x
LEFT JOIN roles l ON l.workspace_id = x.workspace_id AND l.skill = 'lead' AND l.project_id IS NULL
WHERE l.hands IS NULL OR l.hands -> 0 ->> 'agentId' <> x.agent_id::text;
