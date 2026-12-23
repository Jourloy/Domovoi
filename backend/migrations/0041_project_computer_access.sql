-- Only a workspace owner can let a project's agents work outside its local folder.
ALTER TABLE projects ADD COLUMN computer_access boolean NOT NULL DEFAULT false;
