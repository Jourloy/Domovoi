-- Keep identifiers, links and analytics without treating the archive as work.
ALTER TABLE videos ADD imported boolean NOT NULL DEFAULT false;

-- Only import moved a video straight from idea in its creation transaction.
-- Later links, including title matches, belong to a real workflow.
UPDATE videos v SET imported = true
FROM issues i JOIN video_posts b ON b.issue_id = i.id
WHERE v.issue_id = i.id AND b.youtube_id IS NOT NULL
  AND v.stage IN ('publication', 'published')
  AND EXISTS (SELECT FROM activity a WHERE a.issue_id = i.id AND a.kind = 'stage'
              AND a.from_value = 'idea' AND a.to_value IN ('publication','published')
              AND a.created_at = i.created_at)
  AND NOT EXISTS (SELECT FROM video_posts other WHERE other.issue_id = i.id AND other.id <> b.id)
  AND NOT EXISTS (SELECT FROM video_versions x WHERE x.issue_id = i.id);

-- Reconcile a release even when its catalog entry will never change again.
UPDATE video_posts b SET published_at = u.published_at
FROM youtube_uploads u, videos v
WHERE v.issue_id = b.issue_id AND v.imported AND u.channel_id = b.channel_id
  AND u.video_id = b.youtube_id AND u.published_at IS NOT NULL;
UPDATE videos v SET stage = 'published', publish_at = b.published_at
FROM video_posts b WHERE b.issue_id = v.issue_id AND v.imported AND b.published_at IS NOT NULL;
UPDATE issues i SET status_id = (SELECT id FROM statuses WHERE workspace_id = i.workspace_id
                                  AND type = 'completed' ORDER BY position LIMIT 1),
    completed_at = COALESCE(i.completed_at, v.publish_at), question_id = NULL
FROM videos v WHERE v.issue_id = i.id AND v.imported AND v.stage = 'published';

-- Survives a channel reconnect or a temporary disappearance from the catalog.
CREATE TABLE youtube_exclusions (
    project_id uuid REFERENCES projects ON DELETE CASCADE,
    video_id text NOT NULL,
    PRIMARY KEY (project_id, video_id)
);

ALTER TABLE videos DROP CONSTRAINT videos_stage_check,
    ADD CHECK (stage IN ('idea', 'brief', 'brief_review', 'production', 'video_check',
                         'review', 'localization', 'publication', 'published'));
ALTER TABLE video_stages DROP CONSTRAINT video_stages_stage_check,
    ADD CHECK (stage IN ('brief', 'brief_review', 'production', 'video_check', 'review', 'localization', 'publication'));
ALTER TABLE video_stage_files DROP CONSTRAINT video_stage_files_stage_check,
    ADD CHECK (stage IN ('brief', 'brief_review', 'production', 'video_check', 'review', 'localization', 'publication'));
INSERT INTO video_stages(project_id,stage,enabled) SELECT project_id,'video_check',false FROM video_workflows;
