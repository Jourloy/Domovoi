-- A stage between the publication and itself: from there the owner sends an accepted video to be translated and to get
-- its texts for the platforms, which are not written before the video is accepted.
ALTER TABLE videos DROP CONSTRAINT videos_stage_check;
ALTER TABLE videos ADD CONSTRAINT videos_stage_check CHECK (stage IN ('idea', 'brief', 'brief_review', 'production',
    'review', 'localization', 'publication', 'published'));
ALTER TABLE video_stages DROP CONSTRAINT video_stages_stage_check;
ALTER TABLE video_stages ADD CONSTRAINT video_stages_stage_check CHECK (stage IN ('brief', 'brief_review',
    'production', 'review', 'localization', 'publication'));
ALTER TABLE video_stage_files DROP CONSTRAINT video_stage_files_stage_check;
ALTER TABLE video_stage_files ADD CONSTRAINT video_stage_files_stage_check CHECK (stage IN ('brief', 'brief_review',
    'production', 'review', 'localization', 'publication'));
-- Whoever makes the videos of a project wrote their texts until now.
INSERT INTO video_stages (project_id, stage, assignee_id, enabled)
    SELECT w.project_id, 'localization', p.assignee_id, COALESCE(p.enabled, false) AND COALESCE(o.enabled, false)
    FROM video_workflows w
    LEFT JOIN video_stages p ON p.project_id = w.project_id AND p.stage = 'production'
    LEFT JOIN video_stages o ON o.project_id = w.project_id AND o.stage = 'publication';

-- What the video is made in, once its owner has said so, and what it is translated into: codes such as 'en'.
ALTER TABLE videos ADD language text, ADD languages text[] NOT NULL DEFAULT '{}';
-- Without a language it is the video itself. The numbers are common, so a translation made from an accepted version
-- has a higher one, and "v4 0:07" names one file.
ALTER TABLE video_versions ADD language text;
-- Which of the files is published there; without a language the video itself.
ALTER TABLE video_posts ADD language text;
