-- An issue waits for its blockers: the app starts no agent on it until each of them is completed or canceled.
-- A deleted blocker holds nothing.
CREATE TABLE issue_blockers (
    issue_id uuid NOT NULL REFERENCES issues ON DELETE CASCADE,
    blocker_id uuid NOT NULL REFERENCES issues ON DELETE CASCADE,
    PRIMARY KEY (issue_id, blocker_id),
    CHECK (issue_id <> blocker_id)
);
CREATE INDEX issue_blockers_blocker ON issue_blockers (blocker_id);

ALTER TABLE activity DROP CONSTRAINT activity_kind_check;
ALTER TABLE activity ADD CONSTRAINT activity_kind_check CHECK (kind IN ('created', 'title', 'description', 'status',
    'priority', 'assignee', 'labels', 'project', 'parent', 'due_date', 'stage', 'version', 'light', 'blockers'));
