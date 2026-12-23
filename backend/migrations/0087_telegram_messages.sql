-- The message about what waits for a person: the bot deletes it once it waits no more, so that the chat keeps only what
-- still needs an answer. Empty for news that waits for nothing (a finished project, a measurement).
ALTER TABLE telegram_notices ADD COLUMN chat_id bigint, ADD COLUMN message_id bigint;
