-- The app works out the number of heavy slots itself, from what the computer has and what other programs leave of it
-- (docs/heavy-queue.md). max_heavy stays for when the owner switches this off.
ALTER TABLE automation ADD COLUMN heavy_auto boolean NOT NULL DEFAULT false;
