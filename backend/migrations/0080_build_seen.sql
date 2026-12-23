-- Whether the author of a project has opened it since the agents finished it: until then the menu of the site marks it.
ALTER TABLE project_builds ADD COLUMN seen boolean NOT NULL DEFAULT false;
-- What was finished earlier is not news, on the site or in Telegram.
UPDATE project_builds SET seen = true WHERE stage = 'done';
INSERT INTO telegram_notices (user_id, about, at)
SELECT i.creator_id, b.result_id, b.stage_at FROM project_builds b JOIN issues i ON i.id = b.issue_id
WHERE b.stage = 'done' AND b.result_id IS NOT NULL;
