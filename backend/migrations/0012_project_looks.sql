-- A project has a colour and an icon of the same lists as a label (src/labels.rs).
ALTER TABLE projects
    ADD COLUMN color text NOT NULL DEFAULT 'gray',
    ADD COLUMN icon text NOT NULL DEFAULT 'project';
