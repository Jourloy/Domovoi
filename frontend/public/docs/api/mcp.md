# MCP

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

For programs on computers without the tray app. Where it is running, it has its own MCP server without keys,
`http://127.0.0.1:13036/<claude|codex|antigravity>`: it calls REST on behalf of the named agent and can do everything
the `domovoi` command can (`desktop/src/mcp.js`).

`POST /api/v1/mcp` is MCP over Streamable HTTP, JSON-RPC 2.0, with JSON responses only (no SSE),
protocol version `2025-06-18`. `GET` answers 405. Authorization is the same: an agent's key
(the main case) or a person's token; for a person without `?workspace=<slug>`, 400.
`initialize`, `notifications/initialized`, `ping`, `tools/list` and `tools/call` are supported.
The names and arguments of the tools repeat Linear MCP, so that agents' prompts do not change.
A tool's result is `content: [{type: "text", text: <JSON>}]`, an error is `isError: true`
and the text of the error.

| Tool | Arguments | What it does |
| --- | --- | --- |
| `list_issue_statuses` | | statuses |
| `list_issue_labels` | | labels |
| `create_issue_label` | `name` | create a label |
| `list_projects` | | projects |
| `list_users` | | members and agents |
| `list_issues` | `project?`, `state?`, `assignee?`, `label?`, `query?`, `limit?` | like `GET …/issues` |
| `get_issue` | `id` (identifier) | an issue with its description, sub-issues, labels and attachments |
| `save_issue` | `id?`, `title?`, `description?`, `state?` (a status name), `priority?`, `light?`, `assignee?` (a name, id, `me`, `null`), `labels?` (names, replace the set; unknown ones are created), `project?` (a name or `null`), `parentId?` (an identifier or `null`), `contactId?`, `dealId?` (whom it is for, one of the two or `null`), `blockedBy?` (identifiers, replace the set), `requires?` (systems and tags of computers, replace the set), `dueDate?` | without `id` creates (`title` is required), with `id` changes |
| `list_comments` | `issueId` | comments |
| `save_comment` | `issueId?`, `body`, `parentId?`, `question?`, `id?` | without `id` creates one on the issue, with `id` edits your own; `question` means a person's answer is needed, see "Questions" |
| `prepare_attachment_upload` | `issueId`, `fileName`, `size` | start uploading a file, like `POST …/attachments` |
| `create_attachment_from_upload` | `issueId`, `uploadId` | finish the upload; insert `markdown` from the response into a description or a comment |
| `list_telegram_channels` | | the workspace's channels, like `GET …/telegram` without the bots |
| `list_telegram_posts` | `project?`, `stage?`, `from?`, `to?` | like `GET …/posts` |
| `get_telegram_post` | `issueId` | the issue's post |
| `save_telegram_post` | `issueId?`, `title?`, `project?`, `text?`, `media?`, `poll?`, `buttons?`, `silent?`, `protect?`, `pin?`, `captionAbove?`, `linkPreview?`, `channels?` (an id, `@username` or name), `publishAt?` | without `issueId` creates an issue with a post, with it edits the post of a post issue |
| `submit_telegram_post` | `issueId` | send for review or, if allowed, straight to the schedule |
| `move_telegram_post` | `issueId`, `action` | only with `selfPublish`: `unpublish`, `return` to draft or `retry` a failed one |
| `delete_telegram_post` | `issueId` | delete the post, the issue stays; once approved, only with `selfPublish` |
| `repeat_telegram_post` | `issueId`, `title?`, `project?`, `channels?`, `publishAt?` | a new issue with a draft of the same post |
| `list_telegram_post_comments` | `issueId` | what subscribers wrote under the post |
| `get_telegram_channel_members` | `channel`, `days?` | subscribers of a channel by day |

What Linear does not have is done by the tools of the connector (`backend/src/connector.json`): contacts, conversations, deals,
articles, videos, 3D models, builds, measurements, deleting. Those of its tools that do the same as one above, such as
`create_issue`, are not listed here. They ask the routes of the API with the key or the token of the request, so an agent may do with
them what it may do in the API.
