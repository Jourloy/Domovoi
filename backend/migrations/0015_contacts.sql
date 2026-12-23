-- People and companies a project is told about. Domovoi only keeps the correspondence with them: it sends nothing.
CREATE TABLE contacts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    name text NOT NULL,
    organization text NOT NULL DEFAULT '',
    email text,
    -- Social networks, a phone, a site: [{"channel", "value"}] with a channel of src/contacts.rs.
    links jsonb NOT NULL DEFAULT '[]',
    note text NOT NULL DEFAULT '',
    creator_id uuid NOT NULL REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
-- Agents add contacts too: the same address is the same contact.
CREATE UNIQUE INDEX contacts_email ON contacts (workspace_id, lower(email));
CREATE INDEX contacts_workspace ON contacts (workspace_id);

-- A thread with one contact in one channel.
CREATE TABLE conversations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    contact_id uuid NOT NULL REFERENCES contacts ON DELETE CASCADE,
    project_id uuid REFERENCES projects ON DELETE SET NULL,
    channel text NOT NULL,
    subject text NOT NULL DEFAULT '',
    -- What it came to. Until then its state follows from the messages.
    result text CHECK (result IN ('agreed', 'declined', 'no_reply')),
    creator_id uuid NOT NULL REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX conversations_workspace ON conversations (workspace_id);
CREATE INDEX conversations_contact ON conversations (contact_id);
CREATE INDEX conversations_project ON conversations (project_id) WHERE project_id IS NOT NULL;

-- "out" is from us to the contact and has a status, "in" is the contact's answer. A draft has not been sent yet.
CREATE TABLE messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
    direction text NOT NULL CHECK (direction IN ('out', 'in')),
    status text CHECK (status IN ('draft', 'sent', 'delivered', 'read', 'failed')),
    body text NOT NULL,
    -- When it was sent or received, not when it was written down here.
    sent_at timestamptz,
    author_id uuid NOT NULL REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    edited_at timestamptz,
    CHECK ((direction = 'in') = (status IS NULL)),
    CHECK ((sent_at IS NULL) = (status IS NOT DISTINCT FROM 'draft'))
);
CREATE INDEX messages_conversation ON messages (conversation_id, sent_at);

-- The functions of these triggers only need workspace_id. A change of a message changes its conversation's updated_at.
CREATE TRIGGER contacts_announce AFTER INSERT OR UPDATE OR DELETE ON contacts
    FOR EACH ROW EXECUTE FUNCTION announce_issue();
CREATE TRIGGER conversations_announce AFTER INSERT OR UPDATE OR DELETE ON conversations
    FOR EACH ROW EXECUTE FUNCTION announce_issue();
