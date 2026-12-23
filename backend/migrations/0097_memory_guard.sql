-- The app starts no new runs and heavy programs while the memory of its computer runs short (docs/heavy-queue.md,
-- "Keeping memory free").
ALTER TABLE automation ADD COLUMN memory_guard boolean NOT NULL DEFAULT false;
