-- A light issue barely loads the computer: the app starts it in place of a run that waits for a heavy slot
-- (docs/heavy-queue.md).
ALTER TABLE issues ADD COLUMN light boolean NOT NULL DEFAULT false;

ALTER TABLE activity DROP CONSTRAINT activity_kind_check;
ALTER TABLE activity ADD CONSTRAINT activity_kind_check CHECK (kind IN ('created', 'title', 'description', 'status',
    'priority', 'assignee', 'labels', 'project', 'parent', 'due_date', 'stage', 'version', 'light'));
