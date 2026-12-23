-- A recurring issue: what to create and on which days. A day begins by the clock of `time_zone`.
CREATE TABLE recurrences (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    creator_id uuid NOT NULL REFERENCES users,
    title text NOT NULL,
    description text NOT NULL,
    -- A status in use here is not deleted (409), like one of the bug intake.
    status_id uuid NOT NULL REFERENCES statuses,
    priority smallint NOT NULL,
    assignee_id uuid REFERENCES users ON DELETE SET NULL,
    project_id uuid REFERENCES projects ON DELETE CASCADE,
    unit text NOT NULL CHECK (unit IN ('day', 'week', 'month')),
    every smallint NOT NULL CHECK (every BETWEEN 1 AND 99),
    -- Monday is 1; only weeks have them.
    weekdays smallint[] NOT NULL CHECK ((unit = 'week') = (cardinality(weekdays) > 0)),
    -- Intervals are counted from this day, and months take its number.
    starts_on date NOT NULL,
    time_zone text NOT NULL,
    paused boolean NOT NULL,
    next_on date NOT NULL,
    -- The last day that was handled, with a new issue or without.
    last_on date,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX recurrences_workspace ON recurrences (workspace_id);
CREATE INDEX recurrences_next ON recurrences (next_on) WHERE NOT paused;
CREATE TRIGGER recurrences_announce AFTER INSERT OR UPDATE OR DELETE ON recurrences
    FOR EACH ROW EXECUTE FUNCTION announce_issue();

CREATE TABLE recurrence_labels (
    recurrence_id uuid NOT NULL REFERENCES recurrences ON DELETE CASCADE,
    label_id uuid NOT NULL REFERENCES labels ON DELETE CASCADE,
    PRIMARY KEY (recurrence_id, label_id)
);

ALTER TABLE issues ADD COLUMN recurrence_id uuid REFERENCES recurrences ON DELETE SET NULL;
CREATE INDEX issues_recurrence ON issues (recurrence_id) WHERE recurrence_id IS NOT NULL;
