-- How hard the model was told to think. NULL: the app did not tell it, or the program chose by itself.
ALTER TABLE agent_runs ADD COLUMN effort text CHECK (effort <> '');
