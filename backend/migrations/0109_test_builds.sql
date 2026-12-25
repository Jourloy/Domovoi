-- Builds for a person to try ("Test builds" in docs/api.md): when an issue comes to the chosen status, a computer builds the
-- main branch and its app hands the result to the computers that want it over the local network. The commands are in the
-- project's own file, as with releases; neither they nor the result ever come here.
CREATE TABLE test_build_rules (
    project_id uuid PRIMARY KEY REFERENCES projects ON DELETE CASCADE,
    -- NULL: only by hand.
    status_id uuid REFERENCES statuses ON DELETE SET NULL,
    -- The name of a build → the ids of the computers that get it.
    builds jsonb NOT NULL
);

CREATE TABLE test_builds (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
    name text NOT NULL,
    -- Who builds it; NULL until a computer takes it.
    computer_id uuid REFERENCES computers ON DELETE SET NULL,
    -- approval: the owner has not allowed these commands on that computer yet.
    state text NOT NULL DEFAULT 'waiting'
        CHECK (state IN ('waiting', 'approval', 'running', 'done', 'failed', 'stopped')),
    -- The newest commit of the main branch when the build began.
    commit_sha text,
    commit_subject text,
    step smallint NOT NULL DEFAULT 0,
    steps smallint NOT NULL DEFAULT 0,
    note text NOT NULL DEFAULT '',
    log text NOT NULL DEFAULT '',
    -- Bytes of the result.
    size bigint NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    started_at timestamptz,
    finished_at timestamptz
);
CREATE INDEX test_builds_project ON test_builds (project_id, created_at);
CREATE INDEX test_builds_workspace ON test_builds (workspace_id);
CREATE INDEX test_builds_computer ON test_builds (computer_id);
-- One build takes the newest commit for all issues that came before it began.
CREATE UNIQUE INDEX test_builds_waiting ON test_builds (project_id, name) WHERE state = 'waiting';

CREATE TABLE test_build_issues (
    build_id uuid NOT NULL REFERENCES test_builds ON DELETE CASCADE,
    issue_id uuid NOT NULL REFERENCES issues ON DELETE CASCADE,
    PRIMARY KEY (build_id, issue_id)
);
CREATE INDEX test_build_issues_issue ON test_build_issues (issue_id);

-- The result on its way to a computer; that of a build a newer one has replaced is not needed any more and has no rows.
CREATE TABLE test_build_copies (
    build_id uuid NOT NULL REFERENCES test_builds ON DELETE CASCADE,
    computer_id uuid NOT NULL REFERENCES computers ON DELETE CASCADE,
    -- ready: the computer listens at these addresses of its local network until it has the result.
    state text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'ready', 'done')),
    addresses text[] NOT NULL DEFAULT '{}',
    port int NOT NULL DEFAULT 0,
    received bigint NOT NULL DEFAULT 0,
    note text NOT NULL DEFAULT '',
    finished_at timestamptz,
    PRIMARY KEY (build_id, computer_id)
);
CREATE INDEX test_build_copies_computer ON test_build_copies (computer_id);

-- Puts a build in line, or finds the one that has not begun. After one that came to nothing it is for the same issues too.
CREATE FUNCTION queue_test_build(project uuid, build text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
    last record;
    made uuid;
BEGIN
    SELECT id, state INTO last FROM test_builds WHERE project_id = project AND name = build ORDER BY created_at DESC, id LIMIT 1;
    INSERT INTO test_builds (workspace_id, project_id, name) SELECT workspace_id, id, build FROM projects WHERE id = project
    ON CONFLICT (project_id, name) WHERE state = 'waiting' DO UPDATE SET name = EXCLUDED.name RETURNING id INTO made;
    IF last.state IN ('failed', 'stopped') THEN
        INSERT INTO test_build_issues (build_id, issue_id) SELECT made, issue_id FROM test_build_issues WHERE build_id = last.id
        ON CONFLICT DO NOTHING;
    END IF;
    RETURN made;
END $$;

-- Whoever moves the issue: a person, an agent or the API itself. A video and a post change nothing in the project.
CREATE FUNCTION build_for_test() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO test_build_issues (build_id, issue_id)
    SELECT queue_test_build(p.id, b.name), NEW.id
    FROM test_build_rules r JOIN projects p ON p.id = r.project_id AND p.push_main AND p.archived_at IS NULL,
         jsonb_object_keys(r.builds) b(name)
    WHERE r.project_id = NEW.project_id AND r.status_id = NEW.status_id
      AND NOT EXISTS (SELECT 1 FROM videos v WHERE v.issue_id = NEW.id)
      AND NOT EXISTS (SELECT 1 FROM telegram_posts t WHERE t.issue_id = NEW.id)
    ON CONFLICT DO NOTHING;
    RETURN NULL;
END $$;
CREATE TRIGGER issues_test_build AFTER UPDATE OF status_id ON issues
    FOR EACH ROW WHEN (OLD.status_id IS DISTINCT FROM NEW.status_id) EXECUTE FUNCTION build_for_test();
