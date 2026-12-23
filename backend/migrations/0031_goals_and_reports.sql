ALTER TABLE issues ADD COLUMN is_goal boolean NOT NULL DEFAULT false CHECK (NOT (is_goal AND evaluate_project));
-- Keep the Markdown body for clients that read reports as comments.
ALTER TABLE comments ADD COLUMN report jsonb;
