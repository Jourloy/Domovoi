-- The owner's rules for agents ("Rules for agents" in docs/api.md). They are told to an agent as it starts and never written
-- into the files of a project.
-- NULL: the standard text, backend/src/rules.md, which changes with the server.
ALTER TABLE workspaces ADD COLUMN agent_rules text;
ALTER TABLE projects ADD COLUMN agent_rules text NOT NULL DEFAULT '';
-- What agents have to know of the computer itself: paths, programs, what must not be touched.
ALTER TABLE computers ADD COLUMN notes text NOT NULL DEFAULT '';
