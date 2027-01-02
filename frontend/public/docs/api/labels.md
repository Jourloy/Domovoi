# Labels

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `POST /workspaces/{slug}/labels` | `{ name, color?, icon? }` | `{ label }`; an existing one with the same name (ignoring case) — 409 | member, agent |
| `PATCH /workspaces/{slug}/labels/{labelId}` | `{ name?, color?, icon? }` | `{ label }` | member |
| `DELETE /workspaces/{slug}/labels/{labelId}` | | 204, the label is removed from all issues | member |

Labels are shared by the workspace, a name has 1–40 characters. Without `color` and `icon` a new label is `gray` and
`tag`, and so is a label created by name when an issue is saved. An unknown color or icon name is 400. The lists of
names are in `backend/src/labels.rs`, the drawings and colors are on the site (`lib/labels.ts`,
`components/label.module.css`); add a new name in both places.

- `LabelColor`: `gray`, `brown`, `red`, `orange`, `yellow`, `green`, `teal`, `blue`, `violet`, `pink`.
- `LabelIcon`: `tag`, `bug`, `sparkle`, `arrow-up`, `bolt`, `flame`, `star`, `heart`, `flag`, `bookmark`, `target`,
  `rocket`, `bulb`, `flask`, `brush`, `wrench`, `code`, `database`, `globe`, `eye`, `document`, `security`, `analytics`,
  `devices`, `cloud`, `payment`, `email`, `profile`, `clock`, `notifications`, `help`, `ban`, `project`, `home`,
  `gamepad`, `music`, `camera`, `video-clip`, `library`, `commands`.
