-- How long one heavy program may run before the app stops it (docs/heavy-queue.md).
ALTER TABLE automation ADD COLUMN heavy_minutes int NOT NULL DEFAULT 60 CHECK (heavy_minutes BETWEEN 1 AND 240);
