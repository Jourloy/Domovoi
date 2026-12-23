-- A channel may be a publishing default in several projects. Only an unambiguous
-- existing default tells us which project should receive its archive.
ALTER TABLE youtube_channels ADD project_id uuid REFERENCES projects ON DELETE SET NULL;
UPDATE youtube_channels c SET project_id = d.project_id
FROM video_channel_defaults d WHERE c.id = d.channel_id AND NOT EXISTS (
    SELECT FROM video_channel_defaults other
    WHERE other.channel_id = c.id AND other.project_id <> d.project_id
);
ALTER TABLE youtube_oauth ADD project_id uuid REFERENCES projects ON DELETE CASCADE;

ALTER TABLE youtube_uploads ALTER COLUMN published_at DROP NOT NULL,
    ADD scheduled_at timestamptz,
    ADD CHECK (num_nonnulls(published_at, scheduled_at) = 1),
    ADD format text NOT NULL DEFAULT 'video',
    ADD reported_format text;
ALTER TABLE videos ADD format text CHECK (format IN ('video', 'short', 'stream'));
ALTER TABLE youtube_channels ADD archive_at timestamptz;
