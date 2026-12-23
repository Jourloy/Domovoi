-- Where the bot writes to a person about what waits for them. Until they press Start in the bot there is only a code:
-- its SHA-256, like those of keys and invites.
CREATE TABLE telegram_links (
    user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    chat_id bigint,
    -- @username, or the first name of who has none: shows the person which Telegram is connected.
    account text NOT NULL DEFAULT '',
    enabled boolean NOT NULL DEFAULT true,
    -- What began to wait earlier is not news.
    since timestamptz NOT NULL DEFAULT now(),
    code_hash text UNIQUE,
    code_expires_at timestamptz
);
-- What was already sent: a question, a turn of a stage or a paid request, and since when it waits. Kept for two days.
CREATE TABLE telegram_notices (
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    about uuid NOT NULL,
    at timestamptz NOT NULL,
    PRIMARY KEY (user_id, about, at)
);
