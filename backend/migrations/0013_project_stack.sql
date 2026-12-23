-- What a project is made with, when it has been told (the names are in src/projects.rs). Only a game has an engine,
-- only an app or a site has a framework.
ALTER TABLE projects
    ADD COLUMN engine text,
    ADD COLUMN framework text,
    ADD COLUMN languages text[] NOT NULL DEFAULT '{}',
    ADD COLUMN repository text,
    ADD CHECK (type IS NOT DISTINCT FROM 'game' OR engine IS NULL),
    ADD CHECK (coalesce(type IN ('app', 'site'), false) OR framework IS NULL);
