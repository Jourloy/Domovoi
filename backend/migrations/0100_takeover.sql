-- Another computer goes on with an issue when its home has gone silent ("Taking over from a computer that is away" in
-- docs/api.md). saved: what its agents have committed is on the git server; unfinished: the status the work was taken from,
-- until it is done.
ALTER TABLE issue_homes
    ADD COLUMN saved boolean NOT NULL DEFAULT false,
    ADD COLUMN unfinished text;

-- Whether the issue waits for this computer. It is away after as long as a lease lasts.
CREATE FUNCTION keeps_home(project uuid, home issue_homes) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT works_on(project, home.computer_id) AND NOT (home.saved AND EXISTS (
        SELECT 1 FROM computers c WHERE c.id = home.computer_id AND c.reported_at < now() - interval '15 minutes'))
$$;
