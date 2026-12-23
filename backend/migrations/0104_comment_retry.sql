-- A run has stopped by itself, and the question under the issue is only whether to start it again.
ALTER TABLE comments ADD COLUMN retry boolean NOT NULL DEFAULT false;
