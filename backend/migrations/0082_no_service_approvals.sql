-- The owner allows a service once, by choosing its agents and limits: single requests are not approved any more.
-- What was never sent to a provider reserved nothing.
DELETE FROM service_runs WHERE state <> 'reserved';
ALTER TABLE service_runs DROP COLUMN state, DROP COLUMN fingerprint;
ALTER TABLE agent_services DROP COLUMN automatic;
