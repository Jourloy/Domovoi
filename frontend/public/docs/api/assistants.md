# Assistants

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

An assistant in a browser, such as Claude or ChatGPT, or a program that can sign in by itself connects without an app: "Connector".
An assistant with a computer of its own (a ChatGPT dot) works through the app `desktop/assistant`: it is installed there with
the script `assistant.sh` of the release and gives the assistant an MCP server without keys, `http://127.0.0.1:13037/mcp`. An
owner chooses the projects on the site and gives the assistant a one-time code, the app exchanges the code for a key.

An assistant is a `users` row with `kind = "assistant"`, neither a member nor an agent: it is not among `members` and
`agents`, and no issue, stage or run can be given to it. It works for whoever has invited it: articles and videos it creates
have that person as the author, so their reviews wait for them. The key works only while that person is an owner of the
workspace.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/assistants` | | `{ assistants: Assistant[], connector: string \| null }`, `connector` is the address to connect at without an app, `null` without `SITE_URL` | owner |
| `POST /workspaces/{slug}/assistants` | `{ name, projectIds, readOnly? }` | `{ assistant, code }`; 409 if there are 20 already | owner |
| `PUT /workspaces/{slug}/assistants/{id}` | `{ name, projectIds, readOnly? }` | `{ assistant }`, the projects and the access change at once | owner |
| `POST /workspaces/{slug}/assistants/{id}/code` | | `{ assistant, code }`; the key given before works until the new code is used; 409 for a connector | owner |
| `DELETE /workspaces/{slug}/assistants/{id}` | | 204, the key and the tokens stop working, what the assistant has written stays | owner |
| `POST /connections/assistant` | the code in `Authorization: Bearer` | `{ key, assistant: {name}, workspace: {slug, name} }` | the app with a code |
| `DELETE /me/key` | | 204, the app forgets its key | the assistant |

```
Assistant = {
  id, name, projects: id[],      // without archived ones
  connector: string | null,      // the site a connector lives at, "" for a program on a computer; null — it has the app
  readOnly: boolean,
  connected: boolean,            // its app has a key that works, or the connector is signed in
  codeExpiresAt: string | null,  // until when the last code can be used
  lastUsedAt: string | null, createdAt
}
```

A code looks like `ABCD-EFGH-JKLM`, is read in any case and with any spaces or hyphens, lives for an hour and works once. Only
its SHA-256 and that of the key are stored.

A key `dma_…` gets only through `guard` in `backend/src/assistants.rs`. Everything that is not in its list `OPEN` answers 403:
members, settings, statuses, projects themselves, runs, leases, releases, paid services, the event stream, MCP. It may delete
issues, conversations and messages, but a contact only out of a project of its own
(`DELETE /workspaces/{slug}/projects/{projectId}/contacts/{contactId}`): the card may belong to others too. For the rest:

- everything the address, the parameters and the body name (projects, issues, comments, files, contacts, conversations,
  messages, channels) must be in the projects of the assistant, otherwise 404;
- lists show only its projects, whether a project is named or not;
- what is created needs a project; if the assistant has only one, that one is taken. An issue cannot be left without a
  project (400).

With `readOnly` every request that changes something is refused with 409.

The title and the number of an issue from another project may still be seen where an issue of its own is linked to it: as the
parent or in dependencies.

An assistant writes issues, comments, contacts, deals and conversations, moves deals from stage to stage, starts videos and 3D
models, writes articles and Telegram posts. Accepting those stays with people, as with agents.
