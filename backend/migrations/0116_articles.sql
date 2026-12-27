-- Articles for the project's blog: agents find sources on the web, write by the facts from them and translate; a person
-- accepts the text, and the server hands it over to the blog. An article is an issue with stages of its own.

ALTER TABLE roles DROP CONSTRAINT roles_skill_check;
ALTER TABLE roles ADD CONSTRAINT roles_skill_check CHECK (skill IN ('lead', 'artist', 'modeller', 'animator', 'checker',
    'developer', 'sound', 'writer', 'researcher', 'custom'));
ALTER TABLE agent_pauses DROP CONSTRAINT agent_pauses_work_check;
ALTER TABLE agent_pauses ADD CONSTRAINT agent_pauses_work_check
    CHECK (work IN ('issues', 'videos', 'models', 'assets', 'builds', 'analyses', 'articles'));

-- What a person gives agents to write from.
CREATE TABLE knowledge (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('file', 'link', 'note')),
    -- cite: may be named in an article; context: only to understand the subject, never leaves for the web;
    -- style: an example of how to write.
    use text NOT NULL CHECK (use IN ('cite', 'context', 'style')),
    title text NOT NULL,
    -- The address of a link, the text of a note.
    body text NOT NULL DEFAULT '',
    file_key text,
    size bigint,
    upload_id text,
    created_by uuid REFERENCES users ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((kind = 'file') = (file_key IS NOT NULL AND size IS NOT NULL))
);
CREATE INDEX knowledge_project ON knowledge (project_id, created_at);
CREATE TRIGGER knowledge_removed AFTER DELETE ON knowledge
    FOR EACH ROW WHEN (OLD.file_key IS NOT NULL) EXECUTE FUNCTION remember_removed_file();

-- Where the articles of a project are published: an address in the blog that takes signed messages.
CREATE TABLE blogs (
    project_id uuid PRIMARY KEY REFERENCES projects ON DELETE CASCADE,
    -- NULL until the blog is ready to take messages.
    address text,
    secret bytea NOT NULL,
    -- What the blog said at the last check; empty before the first one.
    languages text[] NOT NULL DEFAULT '{}',
    -- NULL: not checked since the address or the key has changed.
    works boolean,
    error text NOT NULL DEFAULT '',
    checked_at timestamptz,
    -- The issue an agent connects it by.
    issue_id uuid REFERENCES issues ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE articles (
    issue_id uuid PRIMARY KEY REFERENCES issues ON DELETE CASCADE,
    stage text NOT NULL DEFAULT 'idea' CHECK (stage IN ('idea', 'research', 'plan', 'plan_review', 'writing', 'check',
        'pictures', 'review', 'localization', 'publication', 'published')),
    stage_at timestamptz NOT NULL DEFAULT now(),
    -- How long it takes to read.
    minutes integer NOT NULL CHECK (minutes BETWEEN 3 AND 60),
    -- What it is written in and what it is translated to.
    language text NOT NULL,
    languages text[] NOT NULL DEFAULT '{}',
    review_plan boolean NOT NULL,
    -- Whether readers see what the text rests on. The facts are kept and checked either way.
    show_sources boolean NOT NULL DEFAULT true,
    -- Where agents take pictures from: drawn by the artist, found on sites with free ones. Empty: no pictures.
    pictures text[] NOT NULL DEFAULT '{}' CHECK (pictures <@ ARRAY['drawn', 'found']),
    -- NULL: a person has not said when. In the past: as soon as it is accepted.
    publish_at timestamptz,
    cover_id uuid REFERENCES attachments ON DELETE SET NULL,
    cover_alt text NOT NULL DEFAULT '',
    accepted_version_id uuid,
    -- Who does the stage now, like in models.
    agent_id uuid REFERENCES users ON DELETE SET NULL,
    agent_model text,
    role_id uuid REFERENCES roles ON DELETE SET NULL,
    check_returns integer NOT NULL DEFAULT 0,
    sent_from text,
    undone_at timestamptz
);

CREATE TABLE article_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    issue_id uuid NOT NULL REFERENCES articles ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('research', 'plan', 'text')),
    language text NOT NULL,
    -- Each kind and language is numbered by itself.
    number integer NOT NULL,
    author_id uuid NOT NULL REFERENCES users,
    body text NOT NULL,
    -- Only a text has these.
    title text NOT NULL DEFAULT '',
    slug text NOT NULL DEFAULT '',
    description text NOT NULL DEFAULT '',
    tags text[] NOT NULL DEFAULT '{}',
    -- Of a translation: the text it was made from, and what the cover is called in its language.
    source_id uuid REFERENCES article_versions ON DELETE CASCADE,
    cover_alt text NOT NULL DEFAULT '',
    -- Only pictures were added: the words are of whoever wrote the version before.
    pictured boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (issue_id, kind, language, number)
);
ALTER TABLE articles ADD FOREIGN KEY (accepted_version_id) REFERENCES article_versions ON DELETE SET NULL;

CREATE TABLE article_sources (
    issue_id uuid NOT NULL REFERENCES articles ON DELETE CASCADE,
    number integer NOT NULL,
    -- A page or something from the knowledge of the project.
    url text,
    knowledge_id uuid REFERENCES knowledge ON DELETE SET NULL,
    title text NOT NULL,
    -- As the source gives it: a day, a month or a year.
    published text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (issue_id, number),
    UNIQUE (issue_id, url)
);
-- A text may say only what is here; it names a fact as [^number].
CREATE TABLE article_facts (
    issue_id uuid NOT NULL,
    number integer NOT NULL,
    source integer NOT NULL,
    claim text NOT NULL,
    -- Word for word from the source.
    quote text NOT NULL,
    -- found: the app has read the quote at the source; unread: the page would not open for it; wrong: a check has turned it down.
    state text NOT NULL CHECK (state IN ('found', 'unread', 'wrong')),
    note text NOT NULL DEFAULT '',
    PRIMARY KEY (issue_id, number),
    FOREIGN KEY (issue_id, source) REFERENCES article_sources ON DELETE CASCADE
);

-- Whose the found pictures are and on what terms, as the site with free pictures says.
CREATE TABLE article_credits (
    attachment_id uuid PRIMARY KEY REFERENCES attachments ON DELETE CASCADE,
    issue_id uuid NOT NULL REFERENCES articles ON DELETE CASCADE,
    title text NOT NULL,
    author text NOT NULL,
    license text NOT NULL,
    -- Empty for the public domain.
    license_url text NOT NULL,
    -- The page of the picture.
    url text NOT NULL
);

-- What the blog has, language by language.
CREATE TABLE article_publications (
    issue_id uuid NOT NULL REFERENCES articles ON DELETE CASCADE,
    language text NOT NULL,
    -- The version the blog has now; NULL: none.
    version_id uuid REFERENCES article_versions ON DELETE SET NULL,
    removing boolean NOT NULL DEFAULT false,
    -- The next message to the blog: the same until it gets through, so that the blog can tell a repeated one from a new one.
    message uuid NOT NULL DEFAULT gen_random_uuid(),
    url text NOT NULL DEFAULT '',
    first_sent_at timestamptz,
    sent_at timestamptz,
    attempts integer NOT NULL DEFAULT 0,
    -- When to try again after a failure; NULL with attempts: a person decides.
    retry_at timestamptz,
    error text NOT NULL DEFAULT '',
    details text NOT NULL DEFAULT '',
    -- What the page of the article has and lacks: [{"name", "ok"}]; NULL: not looked at since the last sending.
    live jsonb,
    PRIMARY KEY (issue_id, language)
);

-- Who does a stage of an article: whoever does it already or has written it before, then the agents of the role by turns.
CREATE FUNCTION article_hand(issue uuid, stage text) RETURNS TABLE (agent uuid, model text, role uuid) LANGUAGE sql STABLE AS $$
    WITH a AS (
        SELECT i.workspace_id, i.project_id, i.number, x.pictures, CASE WHEN x.stage = $2 THEN x.agent_id END AS now,
               (SELECT v.author_id FROM article_versions v WHERE v.issue_id = $1 AND CASE $2
                    WHEN 'research' THEN v.kind = 'research' WHEN 'plan' THEN v.kind = 'plan'
                    WHEN 'writing' THEN v.kind = 'text' AND v.source_id IS NULL AND NOT v.pictured
                    WHEN 'localization' THEN v.kind = 'text' ELSE false END
                ORDER BY v.created_at DESC LIMIT 1) AS author
        FROM articles x JOIN issues i ON i.id = x.issue_id WHERE x.issue_id = $1
    ), r AS (
        SELECT s.id, s.hands FROM a, unnest(CASE $2
            WHEN 'research' THEN ARRAY['researcher', 'lead', 'writer']
            WHEN 'plan' THEN ARRAY['lead', 'writer']
            WHEN 'writing' THEN ARRAY['writer', 'lead']
            WHEN 'localization' THEN ARRAY['writer', 'lead']
            WHEN 'check' THEN ARRAY['checker']
            -- Anybody can look for a picture, only an artist draws.
            WHEN 'pictures' THEN CASE WHEN 'found' = ANY(a.pictures) THEN ARRAY['artist', 'writer', 'lead']
                WHEN 'drawn' = ANY(a.pictures) THEN ARRAY['artist'] ELSE '{}' END ELSE '{}' END) WITH ORDINALITY AS k(skill, n),
            skilled_role(a.workspace_id, a.project_id, k.skill) s
        ORDER BY k.n LIMIT 1
    )
    SELECT c.agent, c.model, c.role FROM a, (
        SELECT (x.hand ->> 'agentId')::uuid AS agent, COALESCE(x.hand ->> 'model', '') AS model, r.id AS role,
               (x.n - 1 - a.number % jsonb_array_length(r.hands) + jsonb_array_length(r.hands))
                   % jsonb_array_length(r.hands) AS turn
        FROM a, r, jsonb_array_elements(r.hands) WITH ORDINALITY AS x(hand, n)
    ) c
    ORDER BY (c.agent = a.now) IS TRUE DESC, (c.agent = a.author) IS TRUE DESC, c.turn LIMIT 1
$$;
