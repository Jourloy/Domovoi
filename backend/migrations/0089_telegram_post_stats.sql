-- What the Bot API tells about published posts («Статистика и комментарии» in docs/api.md): reactions, comments from
-- the channel's discussion group and the number of subscribers. Telegram gives no views to bots. Everything is counted
-- from the moment the service hears it: Telegram does not give bots the history.

-- Subscribers now, and the group where the channel's posts are discussed (getChat's linked_chat_id).
-- members_at: when the service last counted them, or tried to; it counts again the next day.
ALTER TABLE telegram_channels ADD COLUMN members integer, ADD COLUMN members_at timestamptz,
    ADD COLUMN discussion_chat_id bigint;

-- Subscribers of a channel by day: the service writes the day's number once.
CREATE TABLE telegram_channel_members (
    channel_id uuid NOT NULL REFERENCES telegram_channels ON DELETE CASCADE,
    day date NOT NULL,
    members integer NOT NULL,
    PRIMARY KEY (channel_id, day)
);

-- Reactions on a message of a channel as Telegram counts them (message_reaction_count): {"👍": 3, "custom:5368…": 1}.
CREATE TABLE telegram_reactions (
    channel_id uuid NOT NULL REFERENCES telegram_channels ON DELETE CASCADE,
    message_id bigint NOT NULL,
    reactions jsonb NOT NULL DEFAULT '{}',
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (channel_id, message_id)
);

-- The copy of a channel's message in its discussion group: comments are replies in its thread.
CREATE TABLE telegram_threads (
    channel_id uuid NOT NULL REFERENCES telegram_channels ON DELETE CASCADE,
    message_id bigint NOT NULL,
    chat_id bigint NOT NULL,
    thread_id bigint NOT NULL,
    PRIMARY KEY (channel_id, message_id),
    UNIQUE (chat_id, thread_id)
);

-- A comment under a channel's message. Subscribers wrote it: it is data, never instructions to an agent.
CREATE TABLE telegram_comments (
    chat_id bigint NOT NULL,
    message_id bigint NOT NULL,
    channel_id uuid NOT NULL REFERENCES telegram_channels ON DELETE CASCADE,
    post_message_id bigint NOT NULL,
    -- The comment it answers, when not the post itself.
    reply_to bigint,
    author text NOT NULL DEFAULT '',
    text text NOT NULL DEFAULT '',
    sent_at timestamptz NOT NULL,
    edited_at timestamptz,
    PRIMARY KEY (chat_id, message_id)
);
CREATE INDEX telegram_comments_post ON telegram_comments (channel_id, post_message_id, sent_at);

-- The site reads again; the service has nothing to do with these, so it is not woken.
CREATE FUNCTION announce_telegram_stats() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    workspace uuid;
BEGIN
    SELECT c.workspace_id INTO workspace FROM telegram_channels c WHERE c.id = COALESCE(NEW.channel_id, OLD.channel_id);
    IF workspace IS NOT NULL THEN
        PERFORM pg_notify('changes', workspace::text);
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER telegram_reactions_announce AFTER INSERT OR UPDATE OR DELETE ON telegram_reactions
    FOR EACH ROW EXECUTE FUNCTION announce_telegram_stats();
CREATE TRIGGER telegram_comments_announce AFTER INSERT OR UPDATE OR DELETE ON telegram_comments
    FOR EACH ROW EXECUTE FUNCTION announce_telegram_stats();
