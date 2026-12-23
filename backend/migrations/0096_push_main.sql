-- The work on an issue of the project is finished only once it is in the main branch on the server (`pushMain` in
-- docs/api.md). Off: pushing may start a deployment, so an owner turns it on.
ALTER TABLE projects ADD COLUMN push_main boolean NOT NULL DEFAULT false;
