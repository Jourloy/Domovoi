-- What a computer is and has, and which of that an issue asks for ("What an issue requires" in docs/api.md).
-- specs: what the app has found out about the hardware; NULL: an app that does not tell. tags: what an owner adds by hand,
-- such as a game engine with its version.
ALTER TABLE computers
    ADD COLUMN specs jsonb,
    ADD COLUMN tags text[] NOT NULL DEFAULT '{}';
-- Systems (macOS, Windows, Linux) and tags. Only a computer that has all of them works on the issue; empty: any computer.
ALTER TABLE issues ADD COLUMN requires text[] NOT NULL DEFAULT '{}';
ALTER TABLE recurrences ADD COLUMN requires text[] NOT NULL DEFAULT '{}';

-- What the issue requires and the computer does not have. The system of a computer counts as its tag.
CREATE FUNCTION lacks(issue uuid, computer uuid) RETURNS text[] LANGUAGE sql STABLE AS $$
    SELECT ARRAY(
        SELECT x.tag FROM unnest(i.requires) WITH ORDINALITY x(tag, n)
        WHERE NOT EXISTS (SELECT 1 FROM computers c, unnest(c.tags || c.os) has(tag)
                          WHERE c.id = computer AND lower(has.tag) = lower(x.tag))
        ORDER BY x.n)
    FROM issues i WHERE i.id = issue
$$;

-- The home of an issue also ends when the computer does not have what the issue requires any more.
CREATE OR REPLACE FUNCTION keeps_home(project uuid, home issue_homes) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT works_on(project, home.computer_id) AND lacks(home.issue_id, home.computer_id) = '{}'
        AND NOT (home.saved AND (home.unfinished IS NULL OR EXISTS (
            SELECT 1 FROM computers c WHERE c.id = home.computer_id AND c.reported_at < now() - interval '15 minutes')))
$$;

ALTER TABLE activity DROP CONSTRAINT activity_kind_check;
ALTER TABLE activity ADD CONSTRAINT activity_kind_check CHECK (kind IN ('created', 'title', 'description', 'status',
    'priority', 'assignee', 'labels', 'project', 'parent', 'due_date', 'stage', 'version', 'light', 'blockers', 'requires'));
