-- The bar of a review moves from the project to the review step of the path.
ALTER TABLE workflow_steps
    ADD COLUMN review_threshold real CHECK (review_threshold > 0 AND review_threshold <= 10),
    ADD COLUMN review_rule text NOT NULL DEFAULT 'average' CHECK (review_rule IN ('average', 'minimum')),
    ADD COLUMN review_returns int NOT NULL DEFAULT 3 CHECK (review_returns BETWEEN 0 AND 100);

-- A project's own path takes the project's bar.
UPDATE workflow_steps w
SET review_threshold = p.review_threshold, review_rule = p.review_rule, review_returns = p.review_returns
FROM projects p
WHERE w.kind = 'review' AND w.project_id = p.id;

-- The common path takes the strictest bar among the projects of agents that follow it.
UPDATE workflow_steps w
SET review_threshold = p.review_threshold, review_rule = p.review_rule, review_returns = p.review_returns
FROM (
    SELECT DISTINCT ON (workspace_id) workspace_id, review_threshold, review_rule, review_returns
    FROM projects
    WHERE agents AND NOT own_path AND review_threshold IS NOT NULL
    ORDER BY workspace_id, review_threshold DESC, review_rule = 'minimum' DESC, review_returns, id
) p
WHERE w.kind = 'review' AND w.project_id IS NULL AND w.workspace_id = p.workspace_id;

ALTER TABLE projects DROP COLUMN review_threshold, DROP COLUMN review_rule, DROP COLUMN review_returns;
