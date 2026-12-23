-- A workspace has one issue key and one set of statuses: teams only split them. A workspace with several teams keeps
-- the first one: issues of the others get its key and the next numbers, statuses with a name it has join its own.
CREATE TEMP TABLE team_rank AS
SELECT id, workspace_id, row_number() OVER (PARTITION BY workspace_id ORDER BY created_at, key) AS rank FROM teams;

ALTER TABLE workspaces ADD COLUMN key text, ADD COLUMN issue_counter int NOT NULL DEFAULT 0;
UPDATE workspaces w SET key = t.key, issue_counter = t.issue_counter
FROM team_rank r JOIN teams t ON t.id = r.id WHERE r.workspace_id = w.id AND r.rank = 1;
ALTER TABLE workspaces ALTER COLUMN key SET NOT NULL;

UPDATE issues i SET number = w.issue_counter + n.place
FROM (SELECT i.id, row_number() OVER (PARTITION BY r.workspace_id ORDER BY r.rank, i.number) AS place
      FROM issues i JOIN team_rank r ON r.id = i.team_id WHERE r.rank > 1) n, workspaces w
WHERE n.id = i.id AND w.id = i.workspace_id;
UPDATE workspaces w SET issue_counter = w.issue_counter + moved.count
FROM (SELECT r.workspace_id, count(*) FROM issues i JOIN team_rank r ON r.id = i.team_id WHERE r.rank > 1
      GROUP BY r.workspace_id) moved
WHERE moved.workspace_id = w.id;

CREATE TEMP TABLE status_merge AS
SELECT s.id AS old, first_value(s.id) OVER (PARTITION BY r.workspace_id, lower(s.name) ORDER BY r.rank, s.position) AS new
FROM statuses s JOIN team_rank r ON r.id = s.team_id;
DELETE FROM status_merge WHERE old = new;
UPDATE issues i SET status_id = m.new FROM status_merge m WHERE i.status_id = m.old;
UPDATE agent_settings a SET status_id = m.new FROM status_merge m WHERE a.status_id = m.old;
UPDATE automation a SET
    after_testing_id = COALESCE((SELECT new FROM status_merge WHERE old = a.after_testing_id), a.after_testing_id),
    groom_from_id = COALESCE((SELECT new FROM status_merge WHERE old = a.groom_from_id), a.groom_from_id),
    groom_to_id = COALESCE((SELECT new FROM status_merge WHERE old = a.groom_to_id), a.groom_to_id),
    council_status_id = COALESCE((SELECT new FROM status_merge WHERE old = a.council_status_id), a.council_status_id),
    council_to_id = COALESCE((SELECT new FROM status_merge WHERE old = a.council_to_id), a.council_to_id);
DELETE FROM statuses WHERE id IN (SELECT old FROM status_merge);

ALTER TABLE statuses ADD COLUMN workspace_id uuid REFERENCES workspaces ON DELETE CASCADE;
UPDATE statuses s SET workspace_id = o.workspace_id, position = o.place
FROM (SELECT s.id, r.workspace_id,
             row_number() OVER (PARTITION BY r.workspace_id ORDER BY r.rank, s.position, s.name) - 1 AS place
      FROM statuses s JOIN team_rank r ON r.id = s.team_id) o
WHERE o.id = s.id;
ALTER TABLE statuses ALTER COLUMN workspace_id SET NOT NULL;

-- Dropping team_id drops the per-team uniqueness of issue numbers and status names as well.
ALTER TABLE statuses DROP COLUMN team_id;
CREATE UNIQUE INDEX statuses_name ON statuses (workspace_id, lower(name));
ALTER TABLE issues DROP COLUMN team_id;
ALTER TABLE issues ADD CONSTRAINT issues_number UNIQUE (workspace_id, number);
ALTER TABLE video_workflows DROP COLUMN team_id;
ALTER TABLE model_workflows DROP COLUMN team_id;
ALTER TABLE automation DROP COLUMN team_id;
DROP TABLE teams;
DROP TABLE team_rank, status_merge;
