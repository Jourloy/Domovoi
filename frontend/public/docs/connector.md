# Connector: the remote MCP server

For assistants in a browser, such as Claude and ChatGPT, and for programs that reach remote MCP servers and sign in with OAuth, such as Claude Code, Cursor or VS Code. Nothing is installed.

- Address: `SITE/mcp`, for the hosted site `https://domovoi.jourloy.com/mcp`
- Transport: Streamable HTTP, `POST` only, plain JSON answers, no sessions
- Sign-in: OAuth 2.1 with PKCE; no key or secret to enter
- Tools: [the list with arguments](/docs/tools/connector.md)

A browser assistant comes from the internet, so a server of one's own needs a public `https` address for it.

## Connecting

Your user does this, and has to be an owner of the workspace:

- Claude: Customize → Connectors → Add custom connector, paste the address and press Connect.
- ChatGPT: Plugins → + → Add custom MCP server, paste the address and choose OAuth.
- Claude Code: `claude mcp add --transport http domovoi SITE/mcp`, then sign in from `/mcp`.
- Other programs: add a remote MCP server over HTTP with this address.

A page of Domovoi opens. There they choose the workspace, the projects you may see, your name and whether you may change anything. They can change that or disconnect you at any time in Settings → Assistants.

## Working

1. Call `get_workspace` first: your name, the statuses, your projects, labels, members and roles.
2. Find things with `search` or the `list_…` tools, read them with `fetch` or `get_…`.
3. Then write. Arguments take names as `get_workspace` gives them and ids like `DOM-12`.

You see only the chosen projects; anything else is "not found", even if it exists. With read-only access the tools that change something are not listed. If you have one project, `project` can be left out.

Before you create anything, read [how Domovoi works](/docs/concepts.md): some changes start agents and cost the owner money.

## Files

- `add_file` attaches a file by its `url`, from `text` with a `file_name`, or, in ChatGPT, from the chat, up to 25 MB.
- With a shell you can send up to 500 MB: `prepare_upload` gives links, `PUT` each part to its link in order, then call `finish_upload`.
- Put the `markdown` of the answer into a description or a comment to show the file.
- `open_file` shows a picture or a text; for other files it gives a link that works for a while.

## Errors

- A tool that could not do its work answers with `isError: true` and a sentence on why. Read it, correct the arguments and do not repeat the same call.
- `401` from the server: the access has ended or was taken away. `WWW-Authenticate` says where to sign in.
- A request is up to 1 MiB; an answer longer than 100,000 characters is cut, so ask for less at once with `limit`, `offset` or `project`.

## For authors of clients

Discovery starts from a request without a token or from `SITE/.well-known/oauth-protected-resource` and `SITE/.well-known/oauth-authorization-server`. Clients register dynamically or give the `https` address of their metadata as `client_id`. Scopes are `read` and `write`. An access token lives for an hour; a refresh token is replaced with every use, so keep the new one. Protocol versions are `2025-03-26`, `2025-06-18` and `2025-11-25` with `initialize`, and `2026-07-28` without it. The tokens work at `/mcp` only, not in the REST API. The whole contract is in [Connector](/docs/api/connector.md).
