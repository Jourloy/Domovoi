-- The agent a person chose for every stage of a report; NULL lets any enabled agent take it.
ALTER TABLE idea_analyses ADD COLUMN assignee_id uuid REFERENCES users;
