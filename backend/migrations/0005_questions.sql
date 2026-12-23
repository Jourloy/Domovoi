-- The agent's comment that waits for an answer from people. It used to be the label «Waiting for owner», as in Linear.
ALTER TABLE issues ADD COLUMN question_id uuid REFERENCES comments ON DELETE SET NULL;
CREATE INDEX issues_question ON issues (question_id) WHERE question_id IS NOT NULL;

-- A labelled issue still waits if it is open and nobody has written after the agent.
UPDATE issues i SET question_id = last.id
FROM issue_labels il
JOIN labels l ON l.id = il.label_id AND lower(l.name) = 'waiting for owner'
CROSS JOIN LATERAL (SELECT m.id, m.author_id FROM comments m WHERE m.issue_id = il.issue_id
                    ORDER BY m.created_at DESC, m.id DESC LIMIT 1) last
JOIN users u ON u.id = last.author_id AND u.kind = 'app'
WHERE il.issue_id = i.id
  AND i.status_id IN (SELECT id FROM statuses WHERE type NOT IN ('completed', 'canceled'));

DELETE FROM labels WHERE lower(name) = 'waiting for owner';
