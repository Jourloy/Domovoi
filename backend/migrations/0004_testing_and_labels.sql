-- Teams and workspaces made before these became defaults get them too.
-- Testing goes right after In Progress; a team that renamed In Progress has its own process and is left alone.
WITH added AS (
    INSERT INTO statuses (team_id, name, type, position)
    SELECT s.team_id, 'Testing', 'started', s.position + 1 FROM statuses s
    WHERE lower(s.name) = 'in progress' AND s.type = 'started'
    ON CONFLICT DO NOTHING
    RETURNING team_id, position
)
-- The update does not see the rows inserted above, so only the older statuses move.
UPDATE statuses s SET position = s.position + 1
FROM added WHERE s.team_id = added.team_id AND s.position >= added.position;

INSERT INTO labels (workspace_id, name)
SELECT w.id, l.name FROM workspaces w CROSS JOIN (VALUES ('Bug'), ('Feature'), ('Improvement')) l (name)
ON CONFLICT DO NOTHING;
