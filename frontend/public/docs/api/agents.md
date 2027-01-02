# Agents

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/agents` | | `{ agents: (User & { createdAt, keys: Key[] })[] }` | owner |
| `POST /workspaces/{slug}/agents` | `{ name }` | `{ agent: User, key: string }` | owner |
| `PATCH /workspaces/{slug}/agents/{userId}` | `{ name }` | `{ agent }` | owner |
| `DELETE /workspaces/{slug}/agents/{userId}` | | 204: the agent is turned off, its keys are revoked, its authorship is kept | owner |
| `POST /workspaces/{slug}/agents/{userId}/keys` | | `{ key: string }` | owner |
| `DELETE /workspaces/{slug}/agents/{userId}/keys/{keyId}` | | 204 | owner |

```ts
type Key = { id: string; prefix: string; createdAt: string; lastUsedAt: string | null };
```

A key is shown once. An agent does not manage keys and can revoke only its own: `DELETE /me/key` revokes the key the
request came with and answers 204; a person gets 403. This is how the tray app signs out. `prefix` is the first
12 characters (`dmv_` and 8 more). An agent's name is unique among the workspace's active agents, ignoring case: it is
the name the agent is called by in a comment (see "Mentions"). `lastUsedAt` is updated at most once a minute.

An agent that is turned off also disappears from the settings of how agents work and from its roles in the team.
