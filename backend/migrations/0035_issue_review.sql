-- An evaluator scores every issue that reaches the review status and moves it on. Without an agent nobody reviews.
ALTER TABLE automation
    ADD COLUMN review_agent_id uuid REFERENCES users,
    ADD COLUMN review_status_id uuid REFERENCES statuses,
    ADD COLUMN review_to_id uuid REFERENCES statuses,
    -- Where work done by a person goes back; an agent's work goes back to the agent's own status.
    ADD COLUMN review_return_id uuid REFERENCES statuses;

-- NULL: the evaluator only reports. Below the average the work goes back, at most review_returns times.
ALTER TABLE projects
    ADD COLUMN review_threshold real CHECK (review_threshold > 0 AND review_threshold <= 10),
    ADD COLUMN review_returns int NOT NULL DEFAULT 3 CHECK (review_returns BETWEEN 0 AND 100);

ALTER TABLE issues ADD COLUMN review_returns int NOT NULL DEFAULT 0;
