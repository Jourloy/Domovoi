-- Deals: requests that come from the form of a site, or that people and agents write down. A deal is an issue with stages
-- of its own; what a client has sent is kept as it came.

-- The skill of whoever sorts requests out. 0116 comes with `researcher` in the same list, so it stays here.
ALTER TABLE roles DROP CONSTRAINT roles_skill_check;
ALTER TABLE roles ADD CONSTRAINT roles_skill_check CHECK (skill IN ('lead', 'artist', 'modeller', 'animator', 'checker',
    'developer', 'sound', 'writer', 'researcher', 'sales', 'custom'));

-- Not only bugs come in by links now.
UPDATE users SET name = 'Intake' WHERE kind = 'intake' AND name = 'Bug intake';

CREATE TABLE deals (
    issue_id uuid PRIMARY KEY REFERENCES issues ON DELETE CASCADE,
    stage text NOT NULL CHECK (stage IN ('new', 'sorted', 'talks', 'offer', 'won', 'lost')),
    stage_at timestamptz NOT NULL DEFAULT now(),
    contact_id uuid REFERENCES contacts ON DELETE SET NULL,
    -- The person who leads it; NULL: anybody in the workspace.
    owner_id uuid REFERENCES users ON DELETE SET NULL,
    -- When to write to the client again: from then on the deal waits for its owner. Only in talks and with an offer.
    remind_at timestamptz,
    -- What the deal is worth, in a currency of ISO 4217.
    amount numeric(14, 2) CHECK (amount >= 0),
    currency text CHECK (currency ~ '^[A-Z]{3}$'),
    -- What came from the form, never changed: {"text", "name", "email", "phone", "company", "fields": [{"name", "value"}],
    -- "files": [{"id", "name", "size"}]}. The files are attachments of the issue; without an id one was not kept.
    -- NULL: written down here.
    request jsonb,
    CHECK ((amount IS NULL) = (currency IS NULL))
);
CREATE INDEX deals_contact ON deals (contact_id) WHERE contact_id IS NOT NULL;
CREATE INDEX deals_remind ON deals (remind_at) WHERE remind_at IS NOT NULL;

-- A link for the form of a project's site.
CREATE TABLE deal_forms (
    project_id uuid PRIMARY KEY REFERENCES projects ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    -- Who leads what comes by it.
    owner_id uuid REFERENCES users ON DELETE SET NULL,
    issued_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE conversations ADD COLUMN deal_id uuid REFERENCES deals ON DELETE SET NULL;
CREATE INDEX conversations_deal ON conversations (deal_id) WHERE deal_id IS NOT NULL;

-- Whoever a deal is about belongs to the contacts of its project.
CREATE FUNCTION link_deal_contact() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO project_contacts (project_id, contact_id)
    SELECT project_id, NEW.contact_id FROM issues WHERE id = NEW.issue_id
    ON CONFLICT DO NOTHING;
    RETURN NULL;
END $$;
CREATE TRIGGER deals_link_contact AFTER INSERT OR UPDATE OF contact_id ON deals
    FOR EACH ROW WHEN (NEW.contact_id IS NOT NULL) EXECUTE FUNCTION link_deal_contact();

-- Who sorts a request out: the agents of the sales role by turns, or the lead. Nobody, if they do not take the work of the
-- project: then it waits for a person.
CREATE FUNCTION deal_hand(issue uuid) RETURNS TABLE (agent uuid, model text, role uuid) LANGUAGE sql STABLE AS $$
    WITH r AS (
        SELECT i.project_id, i.number, s.id, s.hands
        FROM issues i, unnest(ARRAY['sales', 'lead']) WITH ORDINALITY AS k(skill, n),
             skilled_role(i.workspace_id, i.project_id, k.skill) s
        WHERE i.id = $1 ORDER BY k.n LIMIT 1
    )
    SELECT (x.hand ->> 'agentId')::uuid, COALESCE(x.hand ->> 'model', ''), r.id
    FROM r, jsonb_array_elements(r.hands) WITH ORDINALITY AS x(hand, n)
    WHERE takes(r.project_id, (x.hand ->> 'agentId')::uuid)
    ORDER BY (x.n - 1 - r.number % jsonb_array_length(r.hands) + jsonb_array_length(r.hands)) % jsonb_array_length(r.hands)
    LIMIT 1
$$;
