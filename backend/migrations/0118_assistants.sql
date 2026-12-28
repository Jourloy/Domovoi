-- AI assistants of the owner, such as a ChatGPT dot: they work with some projects through an app of their own. The user is
-- neither a member nor an agent, so no issue and no stage can be given to it.
ALTER TABLE users DROP CONSTRAINT users_kind_check;
ALTER TABLE users ADD CONSTRAINT users_kind_check CHECK (kind IN ('human', 'app', 'intake', 'assistant'));
ALTER TABLE users DROP CONSTRAINT users_check1;
ALTER TABLE users ADD CONSTRAINT users_check1 CHECK ((kind IN ('app', 'intake', 'assistant')) = (workspace_id IS NOT NULL));

-- A disconnected one is gone from here; what it wrote keeps its author.
CREATE TABLE assistants (
    user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    -- The person it works for: reviews of the 3D models it starts wait for them.
    invited_by uuid NOT NULL REFERENCES users,
    -- The one-time code the app trades for a key.
    code_hash text UNIQUE,
    code_expires_at timestamptz,
    -- NULL until the code is used.
    key_hash text UNIQUE,
    connected_at timestamptz,
    last_used_at timestamptz
);

CREATE TABLE assistant_projects (
    assistant_id uuid NOT NULL REFERENCES assistants ON DELETE CASCADE,
    project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
    PRIMARY KEY (assistant_id, project_id)
);
