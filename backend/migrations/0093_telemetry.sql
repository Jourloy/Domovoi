-- What a server of one's own tells about itself (`telemetry.rs`): one row on such a server.
CREATE TABLE own_server (
    one boolean PRIMARY KEY DEFAULT true CHECK (one),
    -- Made up at random. Tells reports of one server from another's and nothing else.
    installation uuid NOT NULL DEFAULT gen_random_uuid(),
    -- NULL until somebody chooses in the settings: what was chosen at the installation holds till then.
    telemetry boolean,
    -- The day of the last report.
    sent date
);

-- The reports that came to domovoi.jourloy.com, a row for a server and a day.
CREATE TABLE telemetry_reports (
    installation uuid NOT NULL,
    day date NOT NULL,
    report jsonb NOT NULL,
    PRIMARY KEY (installation, day)
);
CREATE INDEX telemetry_reports_day ON telemetry_reports (day);
