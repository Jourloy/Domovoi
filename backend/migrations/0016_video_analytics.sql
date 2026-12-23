CREATE TABLE youtube_oauth (
    state_hash text PRIMARY KEY,
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes',
    FOREIGN KEY (workspace_id, user_id) REFERENCES members ON DELETE CASCADE
);

CREATE TABLE youtube_channels (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    external_id text NOT NULL,
    name text NOT NULL,
    language text NOT NULL DEFAULT '',
    playlist text NOT NULL,
    refresh_sealed bytea NOT NULL,
    attempted_at timestamptz,
    collected_at timestamptz,
    error text,
    UNIQUE (workspace_id, external_id),
    FOREIGN KEY (workspace_id, user_id) REFERENCES members ON DELETE CASCADE
);
CREATE TABLE video_channel_defaults (
    project_id uuid NOT NULL REFERENCES video_workflows ON DELETE CASCADE,
    channel_id uuid NOT NULL REFERENCES youtube_channels ON DELETE CASCADE,
    PRIMARY KEY (project_id, channel_id)
);

ALTER TABLE video_posts DROP CONSTRAINT video_posts_pkey,
    ADD COLUMN id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    ADD COLUMN channel_id uuid REFERENCES youtube_channels ON DELETE SET NULL,
    ADD COLUMN youtube_id text,
    ADD UNIQUE (issue_id, channel_id),
    ADD UNIQUE (channel_id, youtube_id),
    ADD CHECK (platform = 'youtube' OR channel_id IS NULL);
CREATE INDEX video_posts_issue ON video_posts (issue_id);

CREATE TABLE youtube_uploads (
    channel_id uuid NOT NULL REFERENCES youtube_channels ON DELETE CASCADE,
    video_id text NOT NULL,
    title text NOT NULL,
    published_at timestamptz NOT NULL,
    metrics jsonb,
    refreshed_at timestamptz,
    PRIMARY KEY (channel_id, video_id)
);

-- A CSV is a snapshot for the chosen dates. Replacing it never adds the same visits twice.
CREATE TABLE steam_utm (
    source_id uuid PRIMARY KEY REFERENCES project_stat_sources ON DELETE CASCADE,
    start_day date NOT NULL,
    end_day date NOT NULL,
    imported_at timestamptz NOT NULL DEFAULT now(),
    rows jsonb NOT NULL
);
