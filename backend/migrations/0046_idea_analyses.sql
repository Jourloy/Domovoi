-- A workspace investigation never creates a project or an issue. Each stage owns one section.
CREATE TABLE idea_analyses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    created_by uuid NOT NULL REFERENCES users,
    brief jsonb NOT NULL,
    stage text NOT NULL DEFAULT 'naming' CHECK (stage IN ('naming','market','strategy','done','failed')),
    sections jsonb NOT NULL DEFAULT '{}',
    agent_id uuid REFERENCES users,
    claim uuid,
    claimed_at timestamptz,
    failures int NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz
);
CREATE INDEX idea_analyses_history ON idea_analyses (workspace_id, created_at DESC);
CREATE TRIGGER analyses_announce AFTER INSERT OR UPDATE ON idea_analyses
    FOR EACH ROW EXECUTE FUNCTION announce_issue();
