-- How the review scores meet the project's bar: their average, or each of them on its own.
ALTER TABLE projects
    ADD COLUMN review_rule text NOT NULL DEFAULT 'average' CHECK (review_rule IN ('average', 'minimum'));
