# Desktop app: the MCP server for sessions on your user's computer

The Domovoi desktop app (Windows, macOS, Linux) runs agents on issues. It also gives an MCP server to the Claude Code, Codex and Antigravity sessions its owner starts by hand on the same computer. There is no token: the address names the agent, and the app acts as that agent, a member of the workspace.

- Claude Code: `http://127.0.0.1:13036/claude`
- Codex: `http://127.0.0.1:13036/codex`
- Antigravity: `http://127.0.0.1:13036/antigravity`
- Transport: Streamable HTTP, `POST` only, plain JSON answers, no authentication
- Tools: [the list with arguments](/docs/tools/desktop-app.md)

Use the address of the agent you are. The owner may have chosen another port: it is in the Settings of the app.

## Connecting

Once, by you with your user's consent or by them:

```sh
claude mcp add --scope user --transport http domovoi http://127.0.0.1:13036/claude
codex mcp add domovoi --url http://127.0.0.1:13036/codex
agy mcp add domovoi http://127.0.0.1:13036/antigravity
```

Then start a new session and call `get_workspace`. The app has to be running and signed in, with that agent connected.

## Doing an issue

"Take DOM-12 from Domovoi" means:

1. Read it with `get_issue`: the description, the comments, the files and `projectRules`, the owner's rules for that project.
2. Call `update_issue` with `assignee` `me` and the status for work in progress from `get_workspace`.
3. Do the work by the project's `AGENTS.md` or `CLAUDE.md` and the owner's rules. They come in the instructions of the server when the session begins.
4. When it is done and checked, say what has changed with `add_comment` and move the issue to the status for review.

Do not put the issue you are working on into the status of an agent: the app would start another session on it. Ask your user in the chat, not in the issue, as long as they are there.

If the app started you on an issue by itself, use the command `domovoi` in the shell as your task says, not this server.

## Files

`attach` takes absolute paths of files on this computer. Files of issues, videos, models and deals are saved on this computer, and the answer has their paths: read them there.

## Paid services

`get_services` shows which services for voices, pictures and 3D models the owner has allowed and what is left to spend. Name the `issue` the work is for and ask with `preview` first: it estimates and spends nothing. Never repeat a paid call by yourself after an error.

## When something is wrong

- No answer on the port: the app is not running, or the server is turned off or has another port in its Settings. Ask your user.
- "Not connected to the Domovoi site": your user signs in to the app with the browser.
- `403`: requests with an `Origin` header or another `Host` are refused, so a web page cannot use the server.
