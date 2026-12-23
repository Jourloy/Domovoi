-- Posts to Telegram channels through the workspace's own bots («Посты в Telegram» in docs/api.md). The API keeps the
-- data and the rules; the service `telegram/` is the only one that talks to Telegram for these bots: it checks bots
-- and channels in `checking`, publishes what is due and writes back what came of it.

-- The number before ':' in the token is the bot's id: one bot gets updates in one place only, so it is connected once.
CREATE TABLE telegram_bots (
    id uuid PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    telegram_id bigint NOT NULL UNIQUE,
    -- Sealed with SECRETS_KEY for the bot's id (secrets.rs).
    token bytea NOT NULL,
    username text NOT NULL DEFAULT '',
    name text NOT NULL DEFAULT '',
    state text NOT NULL DEFAULT 'checking' CHECK (state IN ('checking', 'ok', 'invalid')),
    -- Why the bot does not work, or why it does not hear about new channels.
    error text NOT NULL DEFAULT '',
    update_offset bigint NOT NULL DEFAULT 0,
    created_by uuid NOT NULL REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX telegram_bots_workspace ON telegram_bots (workspace_id);

-- A channel or a group where a bot is. The bot finds it itself when it is made an admin; a person may also name it.
CREATE TABLE telegram_channels (
    id uuid PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    bot_id uuid NOT NULL REFERENCES telegram_bots ON DELETE CASCADE,
    chat_id bigint,
    -- What a person typed (@name or a number), until the check finds the chat.
    handle text NOT NULL DEFAULT '',
    kind text NOT NULL DEFAULT 'channel' CHECK (kind IN ('channel', 'supergroup', 'group')),
    title text NOT NULL DEFAULT '',
    username text NOT NULL DEFAULT '',
    -- {post, edit, delete, pin}: what the bot may do there.
    rights jsonb NOT NULL DEFAULT '{}',
    state text NOT NULL DEFAULT 'checking' CHECK (state IN ('checking', 'ok', 'no_rights', 'left', 'missing')),
    error text NOT NULL DEFAULT '',
    project_id uuid REFERENCES projects ON DELETE SET NULL,
    checked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (bot_id, chat_id)
);
CREATE INDEX telegram_channels_workspace ON telegram_channels (workspace_id);

-- Projects whose posts an agent may publish without a person's review.
CREATE TABLE telegram_autopublish (
    project_id uuid PRIMARY KEY REFERENCES projects ON DELETE CASCADE
);

-- An issue may carry one post. Its content follows the Bot API (PostContent in docs/api.md).
CREATE TABLE telegram_posts (
    issue_id uuid PRIMARY KEY REFERENCES issues ON DELETE CASCADE,
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    content jsonb NOT NULL,
    stage text NOT NULL DEFAULT 'draft' CHECK (stage IN ('draft', 'review', 'scheduled', 'published', 'failed')),
    -- Empty: as soon as it is approved.
    publish_at timestamptz,
    -- A person let the agent publish this post without review.
    autopublish boolean NOT NULL DEFAULT false,
    approved_by uuid REFERENCES users ON DELETE SET NULL,
    approved_at timestamptz,
    created_by uuid NOT NULL REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX telegram_posts_due ON telegram_posts (workspace_id, stage);

-- Where the post goes and what came of it there.
CREATE TABLE telegram_post_targets (
    post_id uuid NOT NULL REFERENCES telegram_posts ON DELETE CASCADE,
    channel_id uuid NOT NULL REFERENCES telegram_channels ON DELETE CASCADE,
    state text NOT NULL DEFAULT 'pending'
        CHECK (state IN ('pending', 'sending', 'sent', 'failed', 'deleting', 'deleted')),
    -- Every message of the post, in order: an album has several, a poll comes last.
    message_ids bigint[] NOT NULL DEFAULT '{}',
    -- The content as it was sent: an edit changes only what differs.
    sent jsonb,
    edit_pending boolean NOT NULL DEFAULT false,
    attempts integer NOT NULL DEFAULT 0,
    retry_at timestamptz,
    error text NOT NULL DEFAULT '',
    url text NOT NULL DEFAULT '',
    sent_at timestamptz,
    edited_at timestamptz,
    PRIMARY KEY (post_id, channel_id)
);

-- The site reads again what changed, and the service wakes up for work.
CREATE FUNCTION announce_telegram() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    workspace uuid;
BEGIN
    IF TG_TABLE_NAME = 'telegram_post_targets' THEN
        SELECT p.workspace_id INTO workspace FROM telegram_posts p WHERE p.issue_id = COALESCE(NEW.post_id, OLD.post_id);
    ELSE
        workspace := COALESCE(NEW.workspace_id, OLD.workspace_id);
    END IF;
    IF workspace IS NOT NULL THEN
        PERFORM pg_notify('changes', workspace::text);
    END IF;
    PERFORM pg_notify('telegram', '');
    RETURN NULL;
END $$;
CREATE TRIGGER telegram_bots_announce AFTER INSERT OR UPDATE OR DELETE ON telegram_bots
    FOR EACH ROW EXECUTE FUNCTION announce_telegram();
CREATE TRIGGER telegram_channels_announce AFTER INSERT OR UPDATE OR DELETE ON telegram_channels
    FOR EACH ROW EXECUTE FUNCTION announce_telegram();
CREATE TRIGGER telegram_posts_announce AFTER INSERT OR UPDATE OR DELETE ON telegram_posts
    FOR EACH ROW EXECUTE FUNCTION announce_telegram();
CREATE TRIGGER telegram_post_targets_announce AFTER INSERT OR UPDATE OR DELETE ON telegram_post_targets
    FOR EACH ROW EXECUTE FUNCTION announce_telegram();
