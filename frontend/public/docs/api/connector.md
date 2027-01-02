# Connector

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

An MCP server for assistants that connect by themselves, `backend/src/connector.rs`: Claude, ChatGPT and others in a browser, and
programs such as Claude Code or Cursor. The person gives them only the address `<SITE_URL>/mcp` and signs in with OAuth. It is on
when the API has `SITE_URL`, the public address of the site; without it all the addresses below answer 404.

What signs in is an assistant like the others: the same rules, the same 20 for a workspace, the same page of the settings. The same
client that signs in again for the same person and workspace stays the same assistant.

These addresses stand at the site itself, not under `/api/v1`, need no `Origin` and are open to any one (CORS):

| Method and path | What it is |
| --- | --- |
| `POST /mcp` | the MCP server; other methods answer 405 |
| `GET /.well-known/oauth-protected-resource`, the same with `/mcp` | the metadata of the server, RFC 9728 |
| `GET /.well-known/oauth-authorization-server` | the metadata of the sign-in, RFC 8414 |
| `POST /oauth/register` | registration of a client, RFC 7591. Nothing is stored: `client_id` holds what the client has said |
| `/oauth/authorize` | a page of the site, where the owner chooses a workspace, projects and access |
| `POST /oauth/token` | `authorization_code` with PKCE (S256 only) and `refresh_token` |
| `POST /oauth/revoke` | RFC 7009: ends the sign-in the token belongs to |

A client may also have its description at an https address, which is then its `client_id` (Client ID Metadata Documents). Clients
have no secrets. An address for the answer is https, `http` on the computer itself with any port, or a scheme of a program. The
scopes are `read` and `write`; who asks only for `read` gets no more, and the owner may give less than was asked for.

The page works through two routes of the API, for people only:

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /connections/oauth?<the parameters of the client>` | | `{ client: {name, host}, readOnly, before: {workspace, name, projectIds, readOnly}[], back }` or `{ redirect }` when the client gets an error at once; 400 when the client or its address is not known: nothing is sent there |
| `POST /connections/oauth` | `{ request, workspace, name, projectIds, readOnly }`, `request` is the parameters as they were | `{ redirect }` with a one-time code; 404 for who is not an owner |

`host` is where the answer goes, `""` for a program on this computer. The name of a client is what it says of itself, so the page
shows the host next to it.

A code lives for 5 minutes and works once: a second or a wrong attempt ends the sign-in. An access token `dmo_…` lives for an hour, a
refresh token `dmr_…` for 90 days and is replaced with every use. The one before works for 2 more minutes, in case the answer was
lost; later its use means that somebody has copied it, and the whole sign-in ends. Only SHA-256 of all of them is stored. The
tokens work only at `/mcp`: any other route of the API answers 401. Without a valid token `/mcp` answers 401 with
`WWW-Authenticate`, from which a client learns where to sign in.

The server speaks both ways of Streamable HTTP, without sessions and with JSON responses only: with `initialize`
(`2025-03-26`, `2025-06-18`, `2025-11-25`) and without it (`2026-07-28`, `server/discover`, the version in `_meta` and in the headers).
A request takes up to 1 MiB. The tools are in `backend/src/connector.json`, what they do in `connector_tools.rs`: they ask the
routes of the API, so the rules above hold for them. With `readOnly` only the tools that read are listed. Files come by an address, as a
text or, in ChatGPT, from the chat, up to 25 MB; larger ones go by the links of `prepare_upload` straight to the storage. A message
takes only files of issues, `open_file` opens its files by the id of the conversation. Results longer than 100,000 characters are cut.
