-- Meshy moves from an API key to its MCP server with an OAuth sign-in, like Tripo. A saved key cannot sign in.
DELETE FROM service_runs WHERE service='meshy' AND state IN ('pending','approved');
DELETE FROM agent_services WHERE service='meshy';

ALTER TABLE tripo_logins RENAME TO service_logins;
ALTER TABLE service_logins
    ADD COLUMN service text NOT NULL DEFAULT 'tripo' CHECK (service IN ('tripo','meshy')),
    DROP CONSTRAINT tripo_logins_pkey,
    ADD PRIMARY KEY (workspace_id, user_id, service);
ALTER TABLE service_logins ALTER COLUMN service DROP DEFAULT;
