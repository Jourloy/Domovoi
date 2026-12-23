ALTER TABLE agent_services
    DROP CONSTRAINT agent_services_service_check,
    ADD CHECK (service IN ('elevenlabs','gemini','tripo','meshy','scenario')),
    ADD COLUMN budget integer NOT NULL DEFAULT 0,
    ADD COLUMN per_project integer NOT NULL DEFAULT 0,
    ADD COLUMN per_issue integer NOT NULL DEFAULT 0,
    ADD COLUMN per_call integer NOT NULL DEFAULT 0,
    ADD COLUMN automatic integer NOT NULL DEFAULT 0,
    ADD CHECK (least(budget,per_project,per_issue,per_call,automatic) >= 0);

-- Keep the original issue/project attribution even if an issue moves or is deleted.
-- Replacing credentials or disconnecting a service must not restore its monetary allowance.
CREATE TABLE service_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    service text NOT NULL,
    agent_id uuid NOT NULL,
    issue_id uuid NOT NULL,
    identifier text NOT NULL,
    project_id uuid,
    operation text NOT NULL,
    fingerprint text NOT NULL,
    cost integer NOT NULL CHECK (cost >= 0),
    state text NOT NULL CHECK (state IN ('pending','approved','declined','reserved')),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX service_runs_account ON service_runs(workspace_id,service,created_at DESC);
