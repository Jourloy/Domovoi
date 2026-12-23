-- Every change of an issue or a comment is announced on the channel "changes" with the workspace's id,
-- whoever made it: REST, MCP or a cascade. Labels of an issue change together with its updated_at.
-- Equal signals of one transaction are sent once, when it commits.
CREATE FUNCTION announce_issue() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('changes', COALESCE(NEW.workspace_id, OLD.workspace_id)::text);
    RETURN NULL;
END $$;
CREATE TRIGGER issues_announce AFTER INSERT OR UPDATE OR DELETE ON issues
    FOR EACH ROW EXECUTE FUNCTION announce_issue();

-- A comment deleted with its issue finds no issue here: that one has announced itself.
CREATE FUNCTION announce_comment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('changes', workspace_id::text) FROM issues
        WHERE id = COALESCE(NEW.issue_id, OLD.issue_id);
    RETURN NULL;
END $$;
CREATE TRIGGER comments_announce AFTER INSERT OR UPDATE OR DELETE ON comments
    FOR EACH ROW EXECUTE FUNCTION announce_comment();
