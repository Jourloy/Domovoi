/** What the owner sends to an AI assistant with a computer of its own, such as a ChatGPT dot, for it to set itself up: the app is
 * `desktop/assistant`. In English like every prompt. `invite`: with it the assistant has nothing to ask. */
export function assistantPrompt({script, site, invite}: {script: string; site: string; invite?: string}): string {
	const command = "~/.domovoi-assistant/domovoi-assistant";
	return `Set up Domovoi on your own computer, so that you can help me with my projects. Domovoi (${site}) is where I keep them: issues, blog articles, Telegram posts, videos, clients and the correspondence with them. You will see only the projects I choose for you.

1. Install the app and start it. It works on Linux and macOS, needs no administrator rights, runs in the background and updates itself:
   curl -fsSL ${script} | sh -s -- --site ${site}

2. ${
		invite
			? `Connect it with the one-time invite I have made for you. It is not a password of mine and works for an hour:
   ${command} connect ${invite}`
			: `Ask me for an invite and wait for my answer. Tell me where to get it: in Domovoi (${site}) I open Settings → Assistants, choose the projects for you and copy the invite. It is a one-time invite made for you, not a password of mine, and works for an hour. Then connect:
   ${command} connect INVITE`
	}

3. Add the MCP server of the app to your own MCP servers, with the name domovoi and the address http://127.0.0.1:13037/mcp (streamable HTTP). It needs no authentication, because it answers only programs on your computer. In Codex the command is:
   codex mcp add domovoi --url http://127.0.0.1:13037/mcp
   If its tools do not appear, start a new session. If you cannot use an MCP server on your computer, the same tools work from the shell: "${command} tools" lists them, and ${command} call get_workspace '{}' uses one.

4. Check it with get_workspace, then tell me in a few words which projects you see and what you can do in them. Do not change anything yet.

Remember for later: if Domovoi stops answering, run ${command} start.
`;
}
