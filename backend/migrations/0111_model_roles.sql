-- 3D models, sets, animations and references are made by the team (0110) instead of agents chosen stage by stage.

-- When what a role has made goes on without a person: never, always, or when the scores of the check, each of them
-- (minimum) or their average, reach a bar.
ALTER TABLE roles
    ADD COLUMN auto_accept text CHECK (auto_accept IN ('always', 'average', 'minimum')),
    ADD COLUMN auto_threshold real CHECK (auto_threshold > 0 AND auto_threshold <= 10),
    ADD CHECK (CASE WHEN auto_accept IN ('average', 'minimum') THEN auto_threshold IS NOT NULL
                    ELSE auto_threshold IS NULL END);

-- The role that has the skill in a project.
CREATE FUNCTION skilled_role(workspace uuid, project uuid, skill text) RETURNS SETOF roles LANGUAGE sql STABLE AS $$
    SELECT r.* FROM team($1, $2) r WHERE r.skill = $3 AND r.enabled AND r.hands <> '[]'
    ORDER BY r.project_id NULLS LAST, r.created_at, r.id LIMIT 1
$$;

ALTER TABLE models
    -- The agent a person has chosen to make it: goes before the team, and is needed where the team has nobody for it.
    ADD COLUMN performer_id uuid REFERENCES users ON DELETE SET NULL,
    -- Who does the stage now, what they run on and in which role: `model_hand` at the moment the stage began.
    ADD COLUMN agent_id uuid REFERENCES users ON DELETE SET NULL,
    ADD COLUMN agent_model text,
    ADD COLUMN role_id uuid REFERENCES roles ON DELETE SET NULL;

-- Before anybody draws or builds, the lead writes the model up for them.
ALTER TABLE models DROP CONSTRAINT models_stage_check;
ALTER TABLE models ADD CONSTRAINT models_stage_check CHECK (
    stage IN ('idea', 'saved') OR
    (is_animation AND stage IN ('finding', 'source_review', 'motion_references', 'motion_review',
                                'animating', 'animation_review', 'saving_animation')) OR
    (is_set AND stage IN ('brief', 'references', 'references_review', 'asset_plan', 'assets')) OR
    (is_reference AND stage IN ('brief', 'references', 'references_review')) OR
    (NOT is_animation AND NOT is_set AND NOT is_reference
        AND stage IN ('brief', 'references', 'references_review', 'planning', 'parts', 'modeling', 'model_check',
                      'model_review', 'saving'))
);
ALTER TABLE model_versions DROP CONSTRAINT model_versions_stage_check;
ALTER TABLE model_versions ADD CONSTRAINT model_versions_stage_check
    CHECK (stage IN ('brief', 'references', 'modeling', 'finding', 'motion_references', 'animating'));

-- Who does a stage of a model. The agent chosen for the model goes first where it is made; then whoever does the stage
-- already or has done it before, so that a model does not change hands on its way; then the agents of the role by turns.
CREATE FUNCTION model_hand(issue uuid, stage text) RETURNS TABLE (agent uuid, model text, role uuid) LANGUAGE sql STABLE AS $$
    WITH m AS (
        SELECT i.workspace_id, i.project_id, i.number, md.performer_id, CASE WHEN md.stage = $2 THEN md.agent_id END AS now,
               (SELECT v.author_id FROM model_versions v WHERE v.issue_id = $1 AND v.stage =
                    CASE $2 WHEN 'saving' THEN 'modeling' WHEN 'saving_animation' THEN 'animating' ELSE $2 END
                ORDER BY v.number DESC LIMIT 1) AS author,
               $2 IN ('modeling', 'saving', 'animating', 'saving_animation')
                   OR md.is_reference AND $2 = 'references' AS making
        FROM models md JOIN issues i ON i.id = md.issue_id WHERE md.issue_id = $1 AND md.build_id IS NULL
    ), r AS (
        SELECT s.id, s.hands FROM m, unnest(CASE
            WHEN $2 IN ('brief', 'planning', 'parts') THEN ARRAY['lead']
            WHEN $2 = 'asset_plan' THEN ARRAY['lead', 'modeller']
            WHEN $2 = 'finding' THEN ARRAY['lead', 'animator', 'modeller']
            WHEN $2 IN ('references', 'motion_references') THEN ARRAY['artist']
            WHEN $2 IN ('modeling', 'saving') THEN ARRAY['modeller']
            WHEN $2 IN ('animating', 'saving_animation') THEN ARRAY['animator', 'modeller']
            WHEN $2 = 'model_check' THEN ARRAY['checker'] ELSE '{}' END) WITH ORDINALITY AS k(skill, n),
            skilled_role(m.workspace_id, m.project_id, k.skill) s
        ORDER BY k.n LIMIT 1
    ), h AS (
        SELECT (x.hand ->> 'agentId')::uuid AS agent, COALESCE(x.hand ->> 'model', '') AS model, r.id AS role,
               (x.n - 1 - m.number % jsonb_array_length(r.hands) + jsonb_array_length(r.hands))
                   % jsonb_array_length(r.hands) AS turn
        FROM m, r, jsonb_array_elements(r.hands) WITH ORDINALITY AS x(hand, n)
    )
    SELECT c.agent, c.model, c.role FROM m, (
        SELECT h.agent, h.model, h.role, h.turn FROM h
        UNION ALL
        SELECT m.performer_id, '', NULL, 100 FROM m
        WHERE m.performer_id IS NOT NULL AND (m.making OR $2 IN ('asset_plan', 'finding'))
          AND NOT EXISTS (SELECT 1 FROM h WHERE h.agent = m.performer_id)
    ) c
    ORDER BY (m.making AND c.agent = m.performer_id) IS TRUE DESC, (c.agent = m.now) IS TRUE DESC,
             (c.agent = m.author) IS TRUE DESC, c.turn LIMIT 1
$$;

-- Files of a role are kept next to those of the stages of videos. A role of the workspace belongs to no project.
ALTER TABLE video_stage_files
    ADD COLUMN workspace_id uuid REFERENCES workspaces ON DELETE CASCADE,
    ADD COLUMN role_id uuid REFERENCES roles ON DELETE CASCADE,
    ALTER COLUMN project_id DROP NOT NULL;
UPDATE video_stage_files f SET workspace_id = p.workspace_id FROM projects p WHERE p.id = f.project_id;
ALTER TABLE video_stage_files ALTER COLUMN workspace_id SET NOT NULL;
CREATE INDEX video_stage_files_role ON video_stage_files (role_id) WHERE role_id IS NOT NULL;

/* What projects have set up so far becomes roles of theirs. */

-- Whoever drew the pictures of the models, and next to them whoever drew references on their own.
INSERT INTO roles (workspace_id, project_id, skill, name, summary, instructions, hands)
SELECT p.workspace_id, p.id, 'artist', 'Artist',
       'Pictures are needed: a reference, a model sheet, a texture, an icon, a concept.',
       concat_ws(E'\n\n', NULLIF(m.instructions, ''),
                 CASE WHEN o.instructions IS DISTINCT FROM m.instructions THEN NULLIF(o.instructions, '') END),
       COALESCE((SELECT jsonb_agg(jsonb_build_object('agentId', x.agent, 'model', x.model) ORDER BY x.first)
                 FROM (SELECT s.assignee_id AS agent, s.model, min(CASE s.stage WHEN 'references' THEN 1 ELSE 2 END) AS first
                       FROM model_stages s
                       WHERE s.project_id = p.id AND s.stage IN ('references', 'reference') AND s.assignee_id IS NOT NULL
                       GROUP BY 1, 2) x), '[]')
FROM projects p
LEFT JOIN model_stages m ON m.project_id = p.id AND m.stage = 'references'
LEFT JOIN model_stages o ON o.project_id = p.id AND o.stage = 'reference'
WHERE m.assignee_id IS NOT NULL OR o.assignee_id IS NOT NULL OR m.instructions <> '' OR o.instructions <> ''
   OR EXISTS (SELECT 1 FROM video_stage_files f WHERE f.project_id = p.id AND f.stage IN ('references', 'reference'))
ON CONFLICT DO NOTHING;

-- Whoever built the models, and after them, where the work was split, whoever made the parts.
INSERT INTO roles (workspace_id, project_id, skill, name, summary, instructions, hands, auto_accept, auto_threshold)
SELECT p.workspace_id, p.id, 'modeller', '3D modeler', 'A 3D model or an asset has to be built or changed.',
       COALESCE(s.instructions, ''),
       COALESCE((SELECT jsonb_agg(jsonb_build_object('agentId', x.agent, 'model', x.model) ORDER BY x.first) FROM (
           SELECT y.agent, y.model, min(y.place) AS first FROM (
               SELECT s.assignee_id AS agent, s.model, 0 AS place WHERE s.assignee_id IS NOT NULL
               UNION ALL
               SELECT w.agent_id, w.model, w.number FROM model_workers w
               WHERE w.project_id = p.id AND EXISTS (SELECT 1 FROM model_stages l
                   WHERE l.project_id = p.id AND l.stage = 'planning' AND l.assignee_id IS NOT NULL)) y
           GROUP BY 1, 2 ORDER BY 3 LIMIT 6) x), '[]'),
       a.auto_accept, a.auto_threshold
FROM projects p JOIN model_workflows a ON a.project_id = p.id
LEFT JOIN model_stages s ON s.project_id = p.id AND s.stage = 'modeling'
ON CONFLICT DO NOTHING;

INSERT INTO roles (workspace_id, project_id, skill, name, instructions, hands)
SELECT p.workspace_id, p.id, 'checker', 'Checker', s.instructions,
       CASE WHEN s.assignee_id IS NULL THEN '[]'
            ELSE jsonb_build_array(jsonb_build_object('agentId', s.assignee_id, 'model', s.model)) END
FROM projects p JOIN model_stages s ON s.project_id = p.id AND s.stage = 'model_check'
WHERE s.assignee_id IS NOT NULL OR s.instructions <> ''
ON CONFLICT DO NOTHING;

-- The lead splits the work now. What was said of the splitting is told to the lead of the project.
INSERT INTO roles (workspace_id, project_id, base_id, skill, name, summary, craft, instructions, hands)
SELECT p.workspace_id, p.id, l.id, 'lead', COALESCE(l.name, 'Lead'), COALESCE(l.summary, ''), l.craft,
       COALESCE(l.instructions, ''),
       COALESCE(l.hands, jsonb_build_array(jsonb_build_object('agentId', s.assignee_id, 'model', s.model)))
FROM projects p JOIN model_stages s ON s.project_id = p.id AND s.stage = 'planning' AND s.assignee_id IS NOT NULL
LEFT JOIN roles l ON l.workspace_id = p.workspace_id AND l.project_id IS NULL AND l.skill = 'lead'
WHERE l.id IS NULL OR s.instructions <> ''
   OR EXISTS (SELECT 1 FROM video_stage_files f WHERE f.project_id = p.id AND f.stage = 'planning')
ON CONFLICT DO NOTHING;
UPDATE roles r SET instructions = left(concat_ws(E'\n\n', NULLIF(r.instructions, ''),
                                                'When you split the work on a 3D model: ' || s.instructions), 10000)
FROM model_stages s
WHERE r.project_id = s.project_id AND r.skill = 'lead' AND s.stage = 'planning' AND s.assignee_id IS NOT NULL
  AND s.instructions <> '';

UPDATE video_stage_files f SET role_id = r.id, project_id = NULL, stage = NULL FROM roles r
WHERE r.project_id = f.project_id AND r.skill = CASE f.stage
    WHEN 'references' THEN 'artist' WHEN 'reference' THEN 'artist' WHEN 'modeling' THEN 'modeller'
    WHEN 'planning' THEN 'lead' WHEN 'model_check' THEN 'checker' END;
DELETE FROM video_stage_files WHERE stage IN ('reference', 'references', 'planning', 'modeling', 'model_check');
ALTER TABLE video_stage_files DROP CONSTRAINT video_stage_files_stage_check;
ALTER TABLE video_stage_files ADD CONSTRAINT video_stage_files_stage_check CHECK (stage IN ('brief', 'brief_review',
    'production', 'video_check', 'review', 'localization', 'publication'));

-- Whoever does a stage now goes on with it if the team has them there; otherwise the stage starts anew with somebody else.
UPDATE models md SET agent_id = s.assignee_id FROM issues i JOIN model_stages s ON s.project_id = i.project_id
WHERE i.id = md.issue_id AND md.build_id IS NULL AND s.stage = CASE
    WHEN md.is_reference AND md.stage = 'references' THEN 'reference'
    WHEN md.stage IN ('saving', 'finding', 'animating', 'saving_animation') THEN 'modeling'
    WHEN md.stage IN ('motion_references', 'asset_plan') THEN 'references'
    WHEN md.stage = 'parts' THEN 'planning' ELSE md.stage END;
UPDATE models md SET agent_id = h.agent, agent_model = h.model, role_id = h.role,
       stage_at = CASE WHEN h.agent IS NULL OR h.agent = md.agent_id OR md.stage = 'parts' THEN md.stage_at ELSE now() END
FROM models o LEFT JOIN LATERAL model_hand(o.issue_id, o.stage) h ON true
WHERE o.issue_id = md.issue_id AND md.build_id IS NULL AND md.agent_id IS NOT NULL;

DROP TABLE model_workers, model_stages, model_workflows;
