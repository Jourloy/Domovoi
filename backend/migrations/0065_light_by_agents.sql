-- Agents look at an issue before they take it into work and say how much it loads the computer; NULL: nobody has yet.
ALTER TABLE issues ALTER COLUMN light DROP NOT NULL, ALTER COLUMN light DROP DEFAULT;
UPDATE issues SET light = NULL;
