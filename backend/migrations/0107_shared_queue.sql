-- One queue for all computers of a project ("A project on several computers" in docs/api.md): an issue whose run has ended goes
-- to whichever computer is free. It stays with its home only while its commits are not on the git server, or while the work was
-- cut short there and the computer is on.
CREATE OR REPLACE FUNCTION keeps_home(project uuid, home issue_homes) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT works_on(project, home.computer_id) AND NOT (home.saved AND (home.unfinished IS NULL OR EXISTS (
        SELECT 1 FROM computers c WHERE c.id = home.computer_id AND c.reported_at < now() - interval '15 minutes')))
$$;

-- The order the owner has given the queue, as numbers of runs (DOM-12, DOM-12#2); NULL: never changed since computers share it.
ALTER TABLE automation ADD COLUMN queue_order text[];
