-- Places in the queue of heavy programs (game engines in batch mode, Blender, builds) on the app's computer.
ALTER TABLE automation ADD COLUMN max_heavy int NOT NULL DEFAULT 1 CHECK (max_heavy BETWEEN 1 AND 4);
