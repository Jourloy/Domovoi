-- Which computer works on an issue now ("Leases of issues" in docs/api.md), so that two never do the same work.
CREATE TABLE issue_leases (
    issue_id uuid NOT NULL REFERENCES issues ON DELETE CASCADE,
    -- '': the issue itself, a number: a part of a 3D model, 'e': its evaluation.
    part text NOT NULL DEFAULT '',
    computer_id uuid NOT NULL REFERENCES computers ON DELETE CASCADE,
    -- Past it another computer may take the work; until one does, this one can still prolong it. An issue given back
    -- keeps its row with the time of that.
    until timestamptz NOT NULL,
    PRIMARY KEY (issue_id, part)
);
CREATE INDEX issue_leases_computer ON issue_leases (computer_id);

-- What agents have already done on an issue where its status does not show it: a vote in the council, a write-up, a stage.
-- The app gives the names and the values. An empty value takes back what was there.
CREATE TABLE issue_marks (
    issue_id uuid NOT NULL REFERENCES issues ON DELETE CASCADE,
    name text NOT NULL,
    value text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (issue_id, name)
);
