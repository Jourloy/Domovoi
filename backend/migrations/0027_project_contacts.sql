-- Contacts are shared. A project can include a contact even before the first conversation.
CREATE TABLE project_contacts (
    project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
    contact_id uuid NOT NULL REFERENCES contacts ON DELETE CASCADE,
    PRIMARY KEY (project_id, contact_id)
);
CREATE INDEX project_contacts_contact ON project_contacts (contact_id);

INSERT INTO project_contacts (project_id, contact_id)
SELECT DISTINCT project_id, contact_id FROM conversations WHERE project_id IS NOT NULL;

-- A thread recorded by an agent also adds the contact to that project's address book.
CREATE FUNCTION link_conversation_contact() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO project_contacts (project_id, contact_id) VALUES (NEW.project_id, NEW.contact_id)
    ON CONFLICT DO NOTHING;
    RETURN NULL;
END $$;
CREATE TRIGGER conversations_link_contact AFTER INSERT OR UPDATE OF project_id ON conversations
    FOR EACH ROW WHEN (NEW.project_id IS NOT NULL) EXECUTE FUNCTION link_conversation_contact();
