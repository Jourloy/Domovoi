-- Agents work without a filesystem boundary again, and a project without a folder runs in the home directory.
ALTER TABLE projects DROP COLUMN computer_access;
