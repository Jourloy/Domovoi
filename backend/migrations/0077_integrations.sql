-- An outside service whose orders the agent does in this project. `name` is also the folder of its handler on the computer.
CREATE TABLE integrations (
    project_id uuid PRIMARY KEY REFERENCES projects ON DELETE CASCADE,
    name text NOT NULL,
    origin text NOT NULL,
    token_hash text NOT NULL UNIQUE,
    agent_id uuid NOT NULL REFERENCES users ON DELETE CASCADE
);
