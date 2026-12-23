-- A video is an issue of its own kind: it has the number, the comments and the questions of an issue, and instead of
-- a status a stage of its project's workflow. Its status only follows the stage by type.
CREATE TABLE video_workflows (
    project_id uuid PRIMARY KEY REFERENCES projects ON DELETE CASCADE,
    -- Gives the videos their numbers.
    team_id uuid NOT NULL REFERENCES teams,
    -- Whether a person accepts the brief before the production.
    brief_review boolean NOT NULL DEFAULT true,
    -- What a new video is published on.
    platforms text[] NOT NULL
);

-- Who answers for a stage and how it is done in this project. Ideas and published videos need nobody.
CREATE TABLE video_stages (
    project_id uuid NOT NULL REFERENCES video_workflows ON DELETE CASCADE,
    stage text NOT NULL CHECK (stage IN ('brief', 'brief_review', 'production', 'review', 'publication')),
    assignee_id uuid REFERENCES users ON DELETE SET NULL,
    instructions text NOT NULL DEFAULT '',
    PRIMARY KEY (project_id, stage)
);

CREATE TABLE videos (
    issue_id uuid PRIMARY KEY REFERENCES issues ON DELETE CASCADE,
    stage text NOT NULL DEFAULT 'idea'
        CHECK (stage IN ('idea', 'brief', 'brief_review', 'production', 'review', 'publication', 'published')),
    stage_at timestamptz NOT NULL DEFAULT now(),
    brief text NOT NULL DEFAULT '',
    publish_at timestamptz,
    accepted_version_id uuid
);
CREATE INDEX videos_publish ON videos (publish_at) WHERE publish_at IS NOT NULL;

-- The file is in the bucket under videos/. Until the upload is complete, upload_id is set and number is not.
CREATE TABLE video_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    issue_id uuid NOT NULL REFERENCES videos ON DELETE CASCADE,
    number int,
    author_id uuid NOT NULL REFERENCES users,
    file_name text NOT NULL,
    file_key text NOT NULL,
    content_type text NOT NULL,
    size bigint NOT NULL,
    upload_id text,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((number IS NULL) = (upload_id IS NOT NULL)),
    UNIQUE (issue_id, number)
);
ALTER TABLE videos ADD FOREIGN KEY (accepted_version_id) REFERENCES video_versions ON DELETE SET NULL;

-- The video on one platform: what it is published with, then where and when it was.
CREATE TABLE video_posts (
    issue_id uuid NOT NULL REFERENCES videos ON DELETE CASCADE,
    platform text NOT NULL CHECK (platform IN ('youtube', 'tiktok', 'instagram')),
    title text NOT NULL DEFAULT '',
    body text NOT NULL DEFAULT '',
    url text,
    published_at timestamptz,
    PRIMARY KEY (issue_id, platform)
);

ALTER TABLE activity DROP CONSTRAINT activity_kind_check;
ALTER TABLE activity ADD CONSTRAINT activity_kind_check CHECK (kind IN ('created', 'title', 'description', 'status',
    'priority', 'assignee', 'labels', 'project', 'parent', 'due_date', 'stage', 'version'));
