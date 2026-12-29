-- Whom an issue is for: a contact, or a deal, whose contact it follows then.
ALTER TABLE issues
    ADD COLUMN contact_id uuid REFERENCES contacts ON DELETE SET NULL,
    ADD COLUMN deal_id uuid REFERENCES deals ON DELETE SET NULL,
    ADD CONSTRAINT issues_client CHECK (contact_id IS NULL OR deal_id IS NULL);
CREATE INDEX issues_contact ON issues (contact_id) WHERE contact_id IS NOT NULL;
CREATE INDEX issues_deal ON issues (deal_id) WHERE deal_id IS NOT NULL;

ALTER TABLE recurrences
    ADD COLUMN contact_id uuid REFERENCES contacts ON DELETE SET NULL,
    ADD COLUMN deal_id uuid REFERENCES deals ON DELETE SET NULL,
    ADD CONSTRAINT recurrences_client CHECK (contact_id IS NULL OR deal_id IS NULL);

ALTER TABLE activity DROP CONSTRAINT activity_kind_check;
ALTER TABLE activity ADD CONSTRAINT activity_kind_check CHECK (kind IN ('created', 'title', 'description', 'status',
    'priority', 'assignee', 'labels', 'project', 'parent', 'due_date', 'stage', 'version', 'light', 'blockers', 'requires', 'role',
    'client'));

-- Whoever an issue is for belongs to the contacts of its project, as with deals.
CREATE FUNCTION link_issue_contact() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO project_contacts (project_id, contact_id) VALUES (NEW.project_id, NEW.contact_id) ON CONFLICT DO NOTHING;
    RETURN NULL;
END $$;
CREATE TRIGGER issues_link_contact AFTER INSERT OR UPDATE OF contact_id, project_id ON issues
    FOR EACH ROW WHEN (NEW.contact_id IS NOT NULL AND NEW.project_id IS NOT NULL) EXECUTE FUNCTION link_issue_contact();
