-- What a project is, when it has been told. Only a game has platforms it comes out on.
ALTER TABLE projects
    ADD COLUMN type text CHECK (type IN ('game', 'app', 'site')),
    ADD COLUMN platforms text[] NOT NULL DEFAULT '{}',
    ADD CHECK (type IS NOT DISTINCT FROM 'game' OR platforms = '{}');

-- A game whose statistics the API collects (src/stats.rs). Another game of the same project is another source.
CREATE TABLE project_stat_sources (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
    platform text NOT NULL CHECK (platform IN ('steam', 'roblox')),
    -- App ID on Steam, universe ID on Roblox.
    game_id bigint NOT NULL,
    name text NOT NULL,
    url text NOT NULL,
    -- The developer's key, encrypted with SECRETS_KEY.
    key_sealed bytea,
    -- How far the sales have been read: the highwatermark of GetChangedDatesForPartner.
    sales_mark text NOT NULL DEFAULT '0',
    error text CHECK (error IN ('key', 'unavailable')),
    attempted_at timestamptz,
    collected_at timestamptz,
    UNIQUE (project_id, platform)
);

CREATE TABLE project_stats (
    source_id uuid NOT NULL REFERENCES project_stat_sources ON DELETE CASCADE,
    metric text NOT NULL,
    day date NOT NULL,
    value double precision NOT NULL,
    PRIMARY KEY (source_id, metric, day)
);
