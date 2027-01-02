# Agent services

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

The paths are relative to `/workspaces/{slug}/services`. The `service` field takes `elevenlabs`, `gemini`, `tripo`,
`meshy` or `scenario`. The settings are available to the workspace owner in "Settings → Services".
Only an agent from the access list can run the tools. There is no separate permission for each request:
the agent immediately does anything that fits the limits.

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /` | | `{ configured, tripoConfigured, meshyConfigured, services, history }`. An agent sees only its own connections, with empty `agentIds` and `history` |
| `PUT /{service}` | `{ key?, agentIds, limit, budget, perProject, perIssue, perCall, unlimited, purpose }` | 204 |
| `GET /{service}/balance` | | `{ balance }`: the credits left on the account, read from the provider at that moment. `null` for a service that does not tell. Owner only |
| `DELETE /{service}` | | 204 |
| `POST /{service}/check` | | 204 if the check passed. Incomplete settings or a service error give 409 with a hint |
| `POST /{tripo\|meshy}/start` | | `{ url, state }` |
| `POST /tripo/invite` | | `{ token }`. A one-time invite. Available until Tripo is connected. 409 for Meshy |
| `POST /{tripo\|meshy}/connect` | `{ state, code }` from the same owner | 204 |
| `POST /run` | `{ tool, issue?, preview?, … }` | an estimate or the tool's result |

`configured` means that the API encrypts keys and tokens with `SECRETS_KEY`. Keys are never in the response. Connecting
requires `key`, for Scenario in the form `API_KEY:API_SECRET`. When changing limits, leave `key` out. Tripo and Meshy
are connected only by signing in to an account; the API rejects a key for them. For [Tripo Studio
MCP](https://www.tripo3d.ai/product-doc/studio/mcp/mcp-guide) set `TRIPO_REDIRECT_URI`, for example
`https://domovoi.jourloy.com/tripo/callback` (the `tripoConfigured` flag), for the [Meshy MCP
server](https://docs.meshy.ai/en/api/remote-mcp) set `MESHY_REDIRECT_URI=http://127.0.0.1:13036/meshy/callback` (the
`meshyConfigured` flag). Meshy registers clients only with a return address on the computer, so the browser returns to
the tray app's local server, which sends it on to `<APP_ORIGIN>/meshy/callback` with the same `code` and `state`.
Signing in to Meshy is possible only on a computer that runs the app with local MCP on port 13036. The API registers a
public client and uses OAuth with PKCE S256 and a one-time `state` valid for 10 minutes. If Meshy gives no refresh
token, the owner signs in again after the access token expires. To edit models, an old Tripo connection has to be made
again with the `asset:edit` scope. After signing in, access is closed. To revoke the access itself in Tripo, open
Authorized apps.

### Checking access without generating

The owner starts the check. Without limits the API looks only at the agents and, where the service tells it, at the balance:
it must not be empty. Otherwise it verifies the number of attempts, the available budget, positive project, issue and
operation limits, and that each selected agent has a valid key. For Tripo and Meshy the API refreshes the token if
needed and requests the list of MCP tools (`tools/list`). It must contain at least one tool that creates a model. For
Meshy the API also calls the free `get_balance`: the balance must cover the rest of the budget. For the other services
the API reads the [ElevenLabs subscription](https://elevenlabs.io/docs/api-reference/user/subscription/get), the
[description of the Gemini text model](https://ai.google.dev/api/models) or the [Scenario
account](https://docs.scenario.com/get-started/documentation/quick-start-guide/step-2-authenticate-your-requests).

The check generates nothing, makes no reservations and changes no permissions or counters.
Access to a particular paid operation, its price and what is left for the chosen issue and project have to be checked
separately with `preview`. The site receives neither the providers' responses nor the keys.

### Connecting Tripo by invite

The owner gives the owner of a Tripo account the link `<APP_ORIGIN>/tripo/invite#<token>`. Meshy has no invites: its
sign-in returns to the Domovoi app, which the invited person does not have.
The link is valid for 10 minutes from its creation, including the time to sign in. A new sign-in or invite
from the same owner in this workspace cancels the previous attempt.
The recipient does not need a Domovoi account. The following paths are relative to `/api/v1`.

| Method and path | Body | Result |
| --- | --- | --- |
| `POST /connections/tripo/preview` | `{ token }` | `{ name, slug, owner }`. Viewing does not use up the link |
| `POST /connections/tripo/start` | `{ token }` | `{ url, state, proof }`. The link stops working at once |
| `POST /connections/tripo/connect` | `{ proof, state, code }` | 204. Only if the person who invited is still an owner and Tripo is not connected yet |

The site keeps `proof` in the current tab until the return from Tripo. It is not in the OAuth address.
For an invalid link or an attempt to connect again the API returns 409.
The invite gives no rights in the workspace. The owner assigns agents and limits separately.

### Budget

In `services` each connection has `service`, the settings fields without the key and two counters.
`used` holds the number of attempts since connecting, `reserved` is the sum of all reservations in this service
over all time. Disconnecting deletes the key and the attempt counter; the history and reservations are kept.
`limit` restricts the number of attempts (0–1,000,000). The other limits are integers from 0 to
1,000,000,000, and missing values are zero. The unit is a US cent for Gemini, a CU for Scenario and
the service's own credit for the rest.

`unlimited: true` turns all the limits off: agents spend while the account has credits. The limits are kept and work again
when it is turned off; the counters and the history go on. Before each paid operation the API reads the balance of Meshy
(`get_balance`) or ElevenLabs (what is left of the subscription, without usage-based billing) and answers 409 if it does
not cover the operation. Tripo, Scenario and Gemini do not tell a balance: there only the service itself refuses, and
Gemini bills for what is used.

`purpose` is what the owner wants made with the service, up to 1,000 characters, for example "characters". Agents make that
with the service without being asked again and everything else without it, 3D in Blender. While it is empty, they use the
service only where an issue or the project asks for it. This is a rule for agents: the API does not compare requests with it.
When an estimate is not `allowed`, they do the work without the service.

- Agents together can use 80% of `budget`, rounded down. The budget is cumulative. For example, with `budget=100` and
  `reserved=30` another 50 can be reserved. For Meshy it is also checked that the account balance (`get_balance` in MCP)
  covers the rest of the budget including the untouchable 20%. Other external balances are not read at run time.
- `perProject` applies to each project separately. Issues without a project form one group. `perIssue` applies to an
  issue, including the parts of a 3D model. The project is taken from the issue at the moment of the run. Moving or
  deleting an issue does not return the reservation. `perCall` limits one operation.
- Operations that use up an attempt need `issue`, for example `DOM-12`. The command in the run folder and the temporary
  MCP tie the request to the issue themselves. In personal sessions and in Antigravity's shared MCP pass `issue`.
  In the native Tripo and Meshy tools use `domovoi_issue` and `domovoi_preview`. The tray app removes them before
  passing the request to the service.
- `preview: true` only asks for an estimate. The response contains `status: "estimate"`, `service`, `operation`,
  `cost`, `remaining` (the smallest remainder across the workspace, project and issue; `null` without limits), `balance`
  (for Meshy, without limits also for ElevenLabs) and `allowed`. In the CLI use `--preview`. An unknown Scenario price blocks the run.
- The server reserves the attempt and the amount under a lock on the connection before sending the operation. Exceeding
  the limits gives 409. An error or a timeout does not return the reservation: the request may already have gone through
  at the provider. Check the charges with the provider and limit spending on its side.
- `history` holds up to 100 latest records. A record's fields are `id`, `service`, `agentId`, `issue`, `project`,
  `operation`, `cost` and `createdAt`. The texts of requests do not get into the log.

### Tools

| `tool` | Other fields | Result or reservation |
| --- | --- | --- |
| `elevenlabs_speech` | `text` up to 500 characters, `voice` | MP3, `eleven_multilingual_v2`, 1 credit per character before the voice's markup |
| `elevenlabs_sound` | `text` up to 450 characters, `seconds` from 1 to 10 | MP3, 40 credits per second |
| `gemini_image` | `text` up to 2,000 characters | PNG or JPEG, `gemini-3.1-flash-image`, 1K, 10 cents |
| `gemini_text` | `text` up to 2,000 characters | `{ text }`, `gemini-3.1-flash-lite`, up to 1,024 tokens per response, 1 cent |
| `tripo_tools` | | `{ tools }` with the schemas of the allowed MCP tools |
| `tripo` | `name`, `arguments` by Tripo's schema | the result of MCP `tools/call`, including `isError` |
| `meshy_tools` | | `{ tools }` with the schemas of the allowed MCP tools, names prefixed with `meshy_` |
| `meshy` | `name` (`meshy_` and the name of the Meshy tool), `arguments` by Meshy's schema | the result of MCP `tools/call`, including `isError` |
| `scenario_model`, `scenario_train` | `model` | checking a model or starting training on a prepared dataset |
| `scenario_generate` | `model`, `text`, optional `style` (the ID of a LoRA model) and `seed` | one image on a compatible base model |
| `scenario_job`, `scenario_asset` | `task` or `asset` | the state of a job by `jobId` or the result by file ID |

For [Scenario](https://docs.scenario.com/api/resources/generate/methods/run_model),
before generating and [training](https://docs.scenario.com/api/resources/models/subresources/train/methods/trigger)
the API makes a request with `dryRun=api`, expects HTTP 269 with a positive `creativeUnitsCost` and rounds the CU up.
Checking a status, viewing a model and downloading files use up no attempts.

For Tripo the [Studio reference
prices](https://github.com/Tripo-Developer/Tripo-Studio-MCP/blob/main/skills/tripo-studio-mcp/references/credit-rules.md)
apply. Creating a model from text or from one or several images reserves 200 credits, with a margin for options;
textures and segmentation reserve 40 each, mesh simplification 30, a rig, UV and motion from text 20 each, motion
retargeting and texture upscaling 10 each, PBR 5. Completing parts, granting an upload of a PNG or JPEG up to 10 MiB and
exporting use an attempt each. Reading models, jobs, motions, presets and exports is available even after the attempts
run out. Unknown tools are closed.

For Meshy the agent sets the arguments, so the API reserves the [price](https://docs.meshy.ai/en/api/pricing)
with the most expensive options: a model from one or several images is 50 credits, a draft model from
text 35, an animation (up to 10 actions) 30, a relief 20, a texture and refining a model from text 15 each,
an image from an image 12, motion from text 10, an image from text 9, a rig and a remesh 5 each,
a rig check and a resize 1 each. Downloading (`download_model`) uses an attempt and the plan's monthly download
limit. The balance, account, jobs and animation library are read without attempts. Uploading files
(`create_upload`) and unknown tools are closed: references are passed as an HTTPS link.

Sound and pictures from Gemini and ElevenLabs arrive as `{ fileName, base64 }`. The tray app saves them locally.
To upload a PNG or JPEG it receives `tripo_create_image_upload_grant`, sends the file directly
and returns `image_key`. A finished Tripo export, a model from `meshy_download_model` and Scenario images
are downloaded into the run folder.
