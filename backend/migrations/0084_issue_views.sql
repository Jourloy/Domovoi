-- When a person last opened an issue. One that somebody else has finished since then is marked on the site.
CREATE TABLE issue_views (
    issue_id uuid NOT NULL REFERENCES issues ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    seen_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (issue_id, user_id)
);
-- What was finished earlier is not news.
INSERT INTO issue_views (issue_id, user_id)
SELECT i.id, m.user_id FROM issues i
JOIN statuses s ON s.id = i.status_id AND s.type IN ('started', 'completed')
JOIN members m ON m.workspace_id = i.workspace_id;
