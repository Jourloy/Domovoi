-- A project may let a finished model go to saving without a person: always, or when the check scores reach a bar.
ALTER TABLE model_workflows
    ADD COLUMN auto_accept text CHECK (auto_accept IN ('always', 'average', 'minimum')),
    ADD COLUMN auto_threshold real CHECK (auto_threshold > 0 AND auto_threshold <= 10),
    ADD CHECK (CASE WHEN auto_accept IN ('average', 'minimum') THEN auto_threshold IS NOT NULL
                    ELSE auto_threshold IS NULL END);
