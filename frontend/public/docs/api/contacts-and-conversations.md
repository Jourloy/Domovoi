# Contacts and conversations

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

Who is told about projects and what they answered. Domovoi keeps the conversations but does not send or receive anything
itself: people and agents write the messages down. All routes are open to members and agents, and both can delete too.

```ts
Contact      = { id, name, organization, email: string | null, links: { channel, value }[], note,
                 creator: User, createdAt, updatedAt, conversationCount, lastMessageAt: string | null }
Conversation = { id, contact: { id, name }, project: { id, name } | null,
                 deal: { id, identifier, title } | null, channel, subject, state, creator: User,
                 messageCount, lastMessage: { direction, status, text } | null,
                 sentAt: string | null, repliedAt: string | null, createdAt, updatedAt }
Message      = { id, conversationId, direction: "out" | "in", status: string | null, body, sentAt: string | null,
                 author: User, createdAt, editedAt: string | null, files: Attachment[] }
```

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /workspaces/{slug}/contacts` | query `project?`, `q?`, `offset?` | `{ contacts, total }` by name |
| `POST /workspaces/{slug}/contacts` | `{ name, projectId?, organization?, email?, links?, note? }` | `{ contact }` |
| `GET /workspaces/{slug}/contacts/{id}` | query `project?` | `{ contact }` |
| `PATCH /workspaces/{slug}/contacts/{id}` | any fields of the contact; `email: null` removes the email, `links` replaces the list | `{ contact }` |
| `DELETE /workspaces/{slug}/projects/{projectId}/contacts/{id}` | | 204. Removes the contact from the project and deletes only this project's conversations with them |
| `DELETE /workspaces/{slug}/contacts/{id}` | | 204: the contact's conversations are deleted together with it |
| `GET /workspaces/{slug}/conversations` | query `contact?`, `project?` (id or `none`), `deal?` (id), `channel?`, `state?`, `q?`, `offset?` | `{ conversations, total }`, latest on top |
| `POST /workspaces/{slug}/conversations` | `{ contactId, channel, subject?, projectId?, dealId?, message }` | `{ conversation }` |
| `GET /workspaces/{slug}/conversations/{id}` | | `{ conversation, messages }` |
| `PATCH /workspaces/{slug}/conversations/{id}` | `{ subject?, projectId? \| null, result? \| null }` | `{ conversation }` |
| `DELETE /workspaces/{slug}/conversations/{id}` | | 204 |
| `POST /workspaces/{slug}/conversations/{id}/messages` | `{ direction, status?, body, sentAt?, files? }` | `{ message }` |
| `PATCH /workspaces/{slug}/messages/{id}` | `{ status?, body?, sentAt?, files? }` | `{ message }` |
| `DELETE /workspaces/{slug}/messages/{id}` | | 204 |

- A contact has one card per workspace. With the `project` parameter the list and the card show only the project's
  contacts, and `conversationCount` and `lastMessageAt` take only its conversations into account. Members of all
  projects see edits to the shared card.
- A contact gets into a project when it is created with `projectId` or when a conversation about the project is
  recorded. If the email is already in the workspace, `POST` with `projectId` adds the existing card to the project and
  keeps its data. Adding it to the same project again returns 409. Old links are determined from conversations.
  Conversations without a project are available with `project=none`.
- Lists return 50 records at a time starting from `offset`. `q` for contacts searches the name, organization, email and
  `links`, `q` for conversations searches the contact's name, the subject and the text of messages.
- `dealId` says which deal a conversation is about. Its contact has to be the one of the deal.
- `channel`: `email`, `telegram`, `whatsapp`, `vk`, `instagram`, `facebook`, `x`, `bluesky`, `linkedin`, `youtube`,
  `tiktok`, `twitch`, `discord`, `reddit`, `steam`, `github`, `phone`, `website`. A contact's email is in `email`, it is
  not in `links`. An email is unique within a workspace, case does not matter.
- `direction`: `out` means we wrote, `in` means the contact answered. Only `out` has a `status`: `draft`, `sent` (the
  default), `delivered`, `read`, `failed`. `sentAt` is when it was sent or received, now if not given; a draft does not
  have it.
- `state` is the result (`result`) if one is set: `agreed`, `declined`, `no_reply`. Otherwise it is determined by the
  latest message, not counting drafts: `waiting` means we are waiting for an answer, `failed` not delivered, `answered`
  the contact answered, `draft` there is only a draft. Recording an answer clears the `no_reply` result.
- `lastMessage.text` is cut to 300 characters. Name and organization are up to 120 characters, subject up to 255, note
  up to 10,000, message up to 50,000, `links` up to 30 of 300 characters each.
- Any member or agent can edit a message: an agent prepares a draft, a person sends it and changes the status.
- `files` are ids of attachments, up to 20: of files the author has uploaded with `POST /workspaces/{slug}/attachments`, and of
  files of issues, a demo made in an issue for example. A file of an issue is copied and the copy takes room in the plan: what was
  sent stays with the message when the issue is deleted. In `PATCH` the list replaces the whole one, so it names the files to keep
  too. The files go with the message. In the CLI it is `--attach PATH` and `--attachment ID`, in the connector `attachments`.
