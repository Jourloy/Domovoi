-- Several computers in one workspace, each with projects of its own. Until now there was one row for all of them.
ALTER TABLE computers DROP CONSTRAINT computers_pkey;
ALTER TABLE computers
    ALTER COLUMN workspace_id SET NOT NULL,
    ADD COLUMN id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- What the app calls itself on its computer, so that signing in again finds the same row. NULL: an app before this
    -- migration, which does not tell; a workspace has one such row at most.
    ADD COLUMN installation uuid,
    ADD COLUMN name text NOT NULL DEFAULT 'Компьютер',
    ADD COLUMN os text CHECK (os IN ('macos', 'windows', 'linux')),
    ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
    -- NULL: it has signed in and not reported yet.
    ALTER COLUMN report DROP NOT NULL,
    ALTER COLUMN reported_at DROP NOT NULL,
    ALTER COLUMN reported_at DROP DEFAULT,
    ADD UNIQUE (workspace_id, installation);
CREATE UNIQUE INDEX computers_unnamed ON computers (workspace_id) WHERE installation IS NULL;

-- The computer whose app holds the key; NULL for keys of other programs and of apps before this migration.
ALTER TABLE agent_keys ADD COLUMN computer_id uuid REFERENCES computers ON DELETE SET NULL;
CREATE INDEX agent_keys_computer ON agent_keys (computer_id);
-- Whose agents work in the project; NULL: the main computer's.
ALTER TABLE projects ADD COLUMN computer_id uuid REFERENCES computers ON DELETE SET NULL;
-- The main computer, chosen by an owner; NULL: the one connected first.
ALTER TABLE automation ADD COLUMN computer_id uuid REFERENCES computers ON DELETE SET NULL;

-- It takes the projects nobody has given to another one, and analyses without a project.
CREATE FUNCTION main_computer(workspace uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT COALESCE(
        (SELECT computer_id FROM automation WHERE workspace_id = workspace),
        (SELECT id FROM computers WHERE workspace_id = workspace ORDER BY created_at, id LIMIT 1))
$$;

-- A computer goes with its last key: the app has signed out, or an owner has revoked it.
CREATE FUNCTION drop_signed_out_computer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE workspace uuid;
BEGIN
    -- An app revokes its keys at once: one after another here, or none of them would be the last.
    PERFORM 1 FROM computers WHERE id = OLD.computer_id FOR UPDATE;
    DELETE FROM computers c
        WHERE c.id = OLD.computer_id AND NOT EXISTS (SELECT 1 FROM agent_keys WHERE computer_id = c.id)
        RETURNING c.workspace_id INTO workspace;
    IF workspace IS NOT NULL THEN
        PERFORM pg_notify('changes', workspace::text);
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER agent_keys_computer AFTER DELETE ON agent_keys
    FOR EACH ROW WHEN (OLD.computer_id IS NOT NULL) EXECUTE FUNCTION drop_signed_out_computer();
