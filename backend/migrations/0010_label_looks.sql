-- A label has a colour and an icon. The API knows their names (src/labels.rs), the site draws them.
ALTER TABLE labels
    ADD COLUMN color text NOT NULL DEFAULT 'gray',
    ADD COLUMN icon text NOT NULL DEFAULT 'tag';

-- The default labels of the workspaces made before look as in the new ones.
UPDATE labels l SET color = d.color, icon = d.icon
FROM (VALUES ('bug', 'red', 'bug'), ('feature', 'violet', 'sparkle'), ('improvement', 'blue', 'arrow-up')) d (name, color, icon)
WHERE lower(l.name) = d.name;
