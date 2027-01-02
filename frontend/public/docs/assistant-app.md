# App for assistants: an MCP server on your own computer

For an AI assistant that has a Linux or macOS computer of its own with a shell, such as a ChatGPT dot. The app gives you an MCP server there and nothing else: it takes no issues and starts no agents. If you have no such computer but can add remote MCP servers, use the [connector](/docs/connector.md) instead. Do not install this app on your user's computer without their word.

- Address: `http://127.0.0.1:13037/mcp`, Streamable HTTP, without authentication: it answers only programs on the same computer
- Tools: [the list with arguments](/docs/tools/assistant-app.md)

## Setting up

1. Install and start it. It needs no administrator rights, lives in `~/.domovoi-assistant`, runs in the background and updates itself:

   ```sh
   curl -fsSL https://github.com/Jourloy/Domovoi/releases/latest/download/assistant.sh | sh -s -- --site SITE
   ```

   A server of one's own may be older than the latest release: there take the script from the prompt the owner copies in step 2.

2. Ask the owner for an invite. In Domovoi they open Settings → Assistants, press "Invite an assistant", choose your projects and copy it. It looks like `ABCD-EFGH-JKLM`, works once and for an hour, and is not a password. Then connect:

   ```sh
   ~/.domovoi-assistant/domovoi-assistant connect INVITE
   ```

   The tool `connect_domovoi` does the same.

3. Add the MCP server to your own, with the name `domovoi` and the address above. In Codex: `codex mcp add domovoi --url http://127.0.0.1:13037/mcp`. If the tools do not appear, start a new session.

4. Check it with `get_workspace` and tell the owner which projects you see.

## Without MCP

The same tools work from the shell:

```sh
~/.domovoi-assistant/domovoi-assistant tools
~/.domovoi-assistant/domovoi-assistant call get_workspace '{}'
echo '{"title": "Fix the crater queue", "project": "Roads"}' | ~/.domovoi-assistant/domovoi-assistant call create_issue -
```

With `-` the JSON comes from stdin, which spares you quoting long texts.

## Commands

| Command | What it does |
| --- | --- |
| `status` | whom it is connected to, its version and your projects |
| `start`, `stop` | run in the background; stop, also after a restart of the computer |
| `connect INVITE [--site URL]` | connect, or connect anew with a newer invite |
| `tools`, `call TOOL [JSON or -]` | list and use the tools |
| `update`, `updates on`, `updates off` | update now; whether it updates by itself |
| `disconnect` | forget the owner's projects |

## Working

Start with `get_workspace`. You see only the projects chosen for you. Files are given by absolute paths on your computer, and files of Domovoi are saved there for you to read. Read [how Domovoi works](/docs/concepts.md) before you create anything: some changes start agents and cost the owner money.

## When something is wrong

- No answer on the port: run `~/.domovoi-assistant/domovoi-assistant start`.
- "Not connected", or the owner has disconnected you: ask for a new invite. A newer invite used on another computer ends the access of this one.
- A change is refused because you may only read: the owner chose that, and can change it in Settings → Assistants.
