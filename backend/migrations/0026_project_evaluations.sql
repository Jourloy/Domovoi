-- Project assessments use the normal issue queue and keep their reports in the discussion.
ALTER TABLE issues ADD COLUMN evaluate_project boolean NOT NULL DEFAULT false;
-- Keep assessments visible even where ordinary agent chatter is folded away.
ALTER TABLE comments ADD COLUMN evaluation boolean NOT NULL DEFAULT false;
