# Members and invites

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `PATCH /workspaces/{slug}/members/{userId}` | `{ role: "owner" \| "member" }` | `{ member }` | owner |
| `DELETE /workspaces/{slug}/members/{userId}` | | 204 | owner; a member can remove themselves |
| `GET /workspaces/{slug}/invites` | | `{ invites: {id, createdAt, expiresAt, createdBy: User}[] }` | owner |
| `POST /workspaces/{slug}/invites` | | `{ invite: {id, token, expiresAt} }` | owner |
| `DELETE /workspaces/{slug}/invites/{id}` | | 204 | owner |
| `GET /invites/{token}` | | `{ workspace: {slug, name}, expiresAt }` or 404 | a person |
| `POST /invites/{token}/accept` | | `{ workspace: {id, slug, name} }` | a person |

An invite is a link for 7 days that works many times until it is revoked. The SHA-256 of the token is stored; the token
itself (32 bytes in base64url) is returned only on creation. The site builds the link `/invite/{token}`. Accepting an
invite as a member succeeds and changes nothing. A removed member stays the author of their issues and comments; the
issues assigned to them lose their assignee.
