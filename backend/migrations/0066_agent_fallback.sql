-- Who does an agent's issues while its subscription limit is used up; NULL: they wait for it.
ALTER TABLE agent_settings ADD COLUMN fallback_id uuid REFERENCES users ON DELETE SET NULL;
