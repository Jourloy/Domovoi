-- A person's portrait and comments look the same in every workspace.
ALTER TABLE users ADD COLUMN appearance jsonb;

CREATE FUNCTION announce_appearance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('appearances', workspace_id::text) FROM members WHERE user_id = NEW.id;
    RETURN NULL;
END $$;
CREATE TRIGGER users_appearance AFTER UPDATE OF appearance ON users
    FOR EACH ROW WHEN (OLD.appearance IS DISTINCT FROM NEW.appearance)
    EXECUTE FUNCTION announce_appearance();
