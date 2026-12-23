-- How long a workspace keeps finished reports; NULL keeps them until a person deletes them.
ALTER TABLE workspaces
    ADD COLUMN analysis_keep int CHECK (analysis_keep BETWEEN 1 AND 999),
    ADD COLUMN analysis_keep_unit text CHECK (analysis_keep_unit IN ('day','month')),
    ADD CONSTRAINT analysis_keep_whole CHECK (num_nonnulls(analysis_keep, analysis_keep_unit) IN (0, 2));
