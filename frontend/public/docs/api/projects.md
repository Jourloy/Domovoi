# Projects

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/projects` | | `{ projects }` | member, agent |
| `POST /workspaces/{slug}/projects` | `{ name, description?, state?, type?, platforms?, engine?, framework?, languages?, repository?, color?, icon?, leadId?, targetDate?, build? }` | `{ project }` | member |
| `GET /workspaces/{slug}/projects/{projectId}` | | `{ project }` | member, agent |
| `PATCH /workspaces/{slug}/projects/{projectId}` | any of the creation fields except `build`; `null` clears those that can be empty | `{ project }` | member |
| `PUT /workspaces/{slug}/projects/{projectId}/archive` | | 204, the project is archived, see "Archive"; repeating changes nothing | member |
| `GET /workspaces/{slug}/waiting` | | `{ projects: Record<string, number>; sections: Record<string, { videos?: number; references?: number; models?: number; articles?: number; deals?: number }>; done: Record<string, number> }` — how many issues of each project wait for the caller, how many of them are in these sections of the project and how many are done but not seen by them | member |
| `PUT`, `DELETE /workspaces/{slug}/projects/{projectId}/pin` | | 204, the project is pinned in the menu or unpinned; repeating changes nothing | member, only for themselves |
| `DELETE /workspaces/{slug}/projects/{projectId}` | | 204, the project's issues, files and conversations are deleted with it | member |

A project name is unique in the workspace, ignoring case (an agent finds a project by name).

The site puts pinned projects first in the side menu. Each member has their own, the same on all their devices; an
archived project is not in `pinned`, after it returns from the archive it is pinned again. Pinning produces no events:
another open page shows it when it requests `Bootstrap` again.

`waiting` counts the same things that the site shows in the groups "Waiting for you" and "Waiting for your answer":
issues with an agent's question (they wait for all members), videos and 3D models at a stage of the caller or at a stage
without a responsible person, deals in `new` and `sorted` and those it is time to write about by the same rule, the
caller's own ideas, `analysis_review` and `references_review` of a project that the caller created. An issue is counted once. Projects without such issues and archived projects are not in the response.
`sections` is the part of the same number that has a section of its own in the menu: videos, references, 3D models and deals, with
agents' questions about them. A project or a section with none is left out.
Requests for paid calls are not included, the settings of services show them. The site requests the numbers again on
every `data: changed`. What goes into `done` is described in "Seeing completed issues".

Deleting a project permanently deletes all its issues at any stage, including videos, 3D models, deals and the build issue,
their comments and files, as well as the project's conversations, processes, stage files, metrics, bug intake and the request form.
Sub-issues from other projects and without a project stay and lose their parent. Contact cards, analysis reports,
connected YouTube channels and run statistics belong to the workspace and stay without a link to the project.

The type is optional. Platforms and an engine can be set only for a project of the type `game`, a framework only for
`app` and `site` (otherwise 400); when the type changes to one that does not fit, they are reset. Any project can have
languages and a repository. The API returns platforms and languages without repeats, in the order of `GamePlatform` and
`Language`. The lists of names are in `backend/src/projects.rs` and in `lib/format.ts` and `lib/stack.ts` of the site,
add a new name in both places.

The color and icon of a project come from the same lists as for labels ("Labels"). Without `color` and `icon` a new
project is `gray` and `project`; an unknown name is 400, `null` keeps the previous value.

### Building a project with agents

In `POST /workspaces/{slug}/projects` the field `build` starts building in one transaction with the project. Without it
the project is created as usual. It needs a type, a description and the workspace automation set up. If an owner creates
the project, it is enabled for agents at once; for a member an owner enables it. The folder is chosen in the app, until
then the project's tasks wait in the queue. The usual queue limits and the pause apply. The build issue is left out of
the list and the counts of regular issues and is deleted together with the project. Its attachments, comments and
questions are available by its number through `/issues`. In the comment feed `issue.build` holds the stage, the time and
the responsible person or agent, like `issue.model`.

```ts
type BuildSetup = {
  scope?: string | null; // the chosen scope of work, 1 to 2000 characters
  analysisId?: string | null; // a finished idea analysis from this workspace
  analystId?: string | null; // without an analyst the analysis and the discussion are skipped
  artistId?: string | null; // Codex or Antigravity, without an artist the project references are skipped
  referenceIds?: string[]; // up to 10 references of the author's own instead of an artist, files of any type
  builderId: string; // the only worker or the orchestrator
  workers?: string[]; // up to six available workers, without them there are no planning and worker stages
  maxWorkers?: number; // 1–6 tasks when workers is not empty, otherwise 0. Defaults to workers.length
  reviewerId?: string | null;
  allowModels?: boolean; // allows ordering models through a separate process
  modelArtistId?: string | null; // Codex or Antigravity, defaults to artistId
  modelerId?: string | null; // defaults to the one who ordered the model
};
type BuildStage = "analysis" | "analysis_review" | "references" | "references_review" | "planning" | "worker" | "building"
  | "assets" | "review" | "demo" | "done";
type BuildCard = {
  identifier: string; title: string; project: { id: string; name: string };
  stage: BuildStage; stageAt: string; revision: number; assignee: User | null;
  taskIndex: number | null; // at the worker stage — the position in tasks from zero
  questionId: string | null; updatedAt: string;
};
type Build = BuildCard & Required<BuildSetup> & {
  type: ProjectType; description: string; feedback: string;
  market: { kind: "report" | "question" | "decision"; text: string }[];
  reports?: {idea: Summary & {brief: Brief; sections: IdeaReport};
             market: (Summary & {brief: Brief; sections: MarketReport}) | null};
  tasks: string[]; taskWorkers: string[]; results: string[]; reviewNotes: string; returns: number;
  result: { identifier: string; title: string } | null; // the issue with the result after demo
  models: { identifier: string; title: string; stage: ModelStage; questionId: string | null }[];
};
```

- `GET /workspaces/{slug}/builds` returns `{builds: BuildCard[]}`. The filters `project` and `stage` can be repeated.
- `GET /workspaces/{slug}/builds/{identifier}` returns `{build: Build}`.
- `POST` to the same address takes `{revision, action, …}` and returns the updated `{build}`. An outdated revision
  number gets 409. A person decides on the analysis and the references. After two returns a person can also approve the
  build at the `review` stage. The other actions are available only to the assigned agent. `files` takes the ids of
  completed attachments of this agent at the current stage, up to 12 files. A person's own references are described
  below.

- `PUT /workspaces/{slug}/builds/{identifier}/seen` answers 204: the author has opened the finished project. The
  project's field `build.awaitedBy` holds the author's id from the `done` stage until this request, `null` the rest of
  the time. The site uses it to mark the project in the menu. A request from another person or before `done` changes
  nothing, an agent gets 403.

#### Replacing agents

`PUT /workspaces/{slug}/builds/{identifier}/agents` is available to a person at any stage except `done` and returns
`{build}`.

```ts
type BuildAgents = {
  analystId?: string; artistId?: string; builderId?: string; reviewerId?: string;
  modelArtistId?: string; modelerId?: string;
  workers?: string[]; // as many as there are now: a replacement takes the place of the previous worker
};
```

- A role without a field stays with the previous agent. The set of stages does not change: a field for a role that the
  project does not have has no effect. Only new agents are checked, artists by the same rules as on creation.
- If the agent of the current stage has changed, the stage starts over: new `stageAt` and `revision`, `questionId` is
  cleared, the history gets an `assignee` entry. The previous agent can no longer hand in the stage. A replacement at
  future stages does not touch the current work.
- Tasks already handed in stay with their workers, the rest in `taskWorkers` go to the replacement. If one worker has
  replaced two, it stays in `workers` once. Replacing workers at `planning` raises `revision`: a plan for the previous
  team gets 409.
- At the `assets` stage the project's unfinished 3D models are restarted in the same way: at `references` when
  `modelArtistId` changes, at `modeling` when `modelerId` or the one who ordered the model changes.

If `analysisId` is given, the API checks that the idea report is finished and belongs to the workspace. Such a build
skips `analysis` and `analysis_review`, even if the client sent `analystId`. When an agent reads the build through
`GET /builds/{identifier}`, the field `reports` holds the whole idea report and the source market report by
`brief.source.marketId`. If the idea was checked on its own, `reports.market` is `null`. Editing the project description
does not change the link to the reports. The command `domovoi build` and the tool `get_build` save the full reports in
local JSON files and return the paths in `reportFiles.idea` and `reportFiles.market` for the reports that exist. The
files are available in the run folder until the agent finishes.

The author's files uploaded before the project was created and referenced in `description` go to the build issue. The
command `domovoi build` downloads them to `briefFiles`. The analyst's answers, the questions and the final decision are
kept in `market` in order and are available to all the later stages. The wizard asks for the scope of work for any type
of project. In `scope` it passes the text of the chosen option or the author's own wording. `domovoi build` returns it
separately from `description`. For old builds `scope` is `null`, and agents go by the description and the author's
decisions.

Instead of an agent's drawings a person can give their own references: from 1 to 10 files of any type. On creation these
are the author's files uploaded before the project, in `referenceIds`; together with `artistId` they get 400. At the
`references_review` stage it is the action `references` with `files`, which holds this person's files from the build
issue. They replace the agent's drawings, and work starts without a new review. In both cases the files are visible in
`referenceIds`, and `domovoi build` gives their paths in `references`.

After the approvals a build with non-empty `workers` starts with `planning`, the others with `building`. `workers` may
include the builder itself, then it does the tasks of the plan in separate sessions.

| Stage | Action and fields | Next stage |
| --- | --- | --- |
| `analysis` | `analysis` with a report in `note`, up to 20,000 characters | `analysis_review` |
| `analysis_review` | `revise` with a question or `approve` with an optional decision in `note`, up to 2000 characters | `analysis` again or the first chosen stage after the analysis |
| `references` | `references`, `files` with images | `references_review` |
| `references_review` | `revise` with `note` up to 2000 characters, `approve` or `references` with one's own `files` | a new drawing or the start of work |
| `planning` | `plan`, an array `tasks` of 1 to `maxWorkers` objects `{worker, task}`, a task up to 4000 characters | `worker` |
| `worker` | `part`, `note` up to 1000 characters | the next worker or `building` |
| `building` | `built` | `review`, without a review `demo` at once |
| `worker` or `building` | only with `allowModels`, the action `models` and an array `models` of 1–12 pairs `{title, description}` | `assets`, then the interrupted step |
| `review` | an evaluation of the build, up to two returns. For manual control there are still `revise` with `note` up to 2000 characters and `approve` | `building` or `demo` |
| `demo` | `demo`, `note` up to 320 characters, `files` with at least two screenshots and an MP4 or WebM video | `done` |

The API puts the result of `demo` into a regular issue of the project, "Check project “…”", in the status
`In Review`. If there is no such status, the issue goes to the last status of the type `started`. The description is
`note` with the files below it as `attachment:<id>`. The files move from the build issue to this issue, its number and
title are in `result`.

In the plan `worker` is the position in `workers` starting from one. One worker can get several tasks. For older clients
an array of strings is still accepted, one task per worker within the limit. In the response the tasks and the ids of
the assigned agents are in `tasks` and `taskWorkers`. Subagents work in turn in one folder. The number `taskIndex`
equals the length of `results`. After ordering a 3D model a subagent goes on with its task in the same session.

A worker can always model on its own. `allowModels` needs an artist for 3D. The artist draws a sheet, the modeler checks
it against the task, builds the model and saves it to the project folder. While they work, the build frees its place in
the queue. The models are visible in the common list. Such models follow the path `references → modeling → saved`, a
preview and a `.blend` are enough. There is no review, manual acceptance, separate saving or cancellation. The settings
of regular models do not change. After the last model the build resumes with a new revision.

### Game statistics

The metrics of a game on Steam and Roblox. They are available to people, not agents: revenue can be among them.

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /workspaces/{slug}/projects/{projectId}/stats` | | `ProjectStats` |
| `PUT /workspaces/{slug}/projects/{projectId}/stats/{platform}` | `{ game, key? }` | `ProjectStats` |
| `DELETE /workspaces/{slug}/projects/{projectId}/stats/{platform}` | | 204, the metrics and the key are deleted |

```ts
type ProjectStats = {
  markers?: { identifier: string; name: string; platform: Platform; channel: string | null; publishedAt: string }[];
  closed: { identifier: string; title: string; completedAt: string }[]; // completed issues of the project, oldest first
  goals: { identifier: string; title: string; completedAt: string }[];  // reached goals of the project, oldest first
  sources: StatSource[]; // connected platforms out of those chosen in the project
  keysAllowed: boolean;  // SECRETS_KEY is set on the server, keys can be saved
};
type StatSource = {
  platform: "steam" | "roblox"; name: string; url: string; // the game as the platform calls it
  hasKey: boolean;                      // the API never returns the key itself
  error: "key" | "unavailable" | null;  // the platform rejected the key; part of the data did not arrive
  collectedAt: string | null;           // the last collection without platform failures
  metrics: { [metric: string]: [day: string, value: number][] }; // the last 90 days, days in UTC, oldest to newest
};
```

`game` is a link to the game's page or its number: the App ID on Steam, the Place ID on Roblox. Without `key` the
previous key of the same game stays, `null` deletes it. The API checks the game and the key with the platform right
away: no such game or a key that does not fit is 400, no answer from the platform is 409. Another game starts the
statistics over, without the previous metrics and key. A platform that is not in `platforms` is 409; if it is removed
later, collection stops, and the metrics and the key are kept until it comes back or until `DELETE`.

In the GET response the field `markers` marks video releases of the last 91 days, `closed` has the regular issues
completed in the same period, archived ones too. Goals, videos, 3D models and project evaluations are not in it.
`goals` has the goals reached in the same period, archived ones too: the site marks their days on the charts. To
compare with an older publication, pass `?around=YYYY-MM-DD`. Then `metrics` has the 31 days before the chosen date, the
date itself and 30 days after it. The extra day is needed to calculate the change of cumulative metrics.

Collection runs in the background: right after `PUT` and then once an hour. After it an event goes to the stream of
changes. The `name` of a Roblox game is updated along the way: while a game is closed, the platform returns
`[TITLE UNAVAILABLE]` instead of its name.

| Platform | Without a key | With a key |
| --- | --- | --- |
| Steam | `players`, `reviews`, `rating`, `followers` | `wishlists`, `wishlist_adds`, `wishlist_deletes`, `wishlist_bought`, `units`, `revenue` (USD) |
| Roblox | `players`, `visits`, `favorites`, `rating` | `dau`, `revenue` (Robux), `retention_d1`, `retention_d7` (percent), `session` (minutes) |

- `players` is the highest reading of the day; `rating` is the share of positive reviews or ratings in percent.
- Public metrics accumulate from the day of connection, the platforms do not give past values. With a key the API also
  loads the history: all of it on Steam, 90 days on Roblox.
- `wishlist_language:<language>` shows wishlist additions by language from Steam's `language_summary`. The marker
  `wishlist_languages` is there on days when the breakdown matched the total number of additions. Only on such days can
  a missing language be taken as zero. The language of a channel is set by an owner, it does not determine the player's
  language.
- `wishlists` is the outstanding wishlist balance: additions minus deletions, purchases and gifts (`wishlist_bought`)
  since the first day.
- `units` and `revenue` on Steam are net of refunds, `revenue` also net of taxes, before Steam's share. Days for which
  Steam sent no sales are not in the response.
- The API takes `followers` from the community page. Steam often refuses programs (429), this is not counted as an
  error: on such days there is no value.
- The Steam key is a Web API key of a Financial API Group, the Roblox key is an Open Cloud key with the permission
  `universe.analytics:read`. In the database they are encrypted with `SECRETS_KEY` (`backend/src/secrets.rs`).

### Bug intake

A link through which a project's game or site sends bugs. People decide on the site where a bug goes: the status and
labels are set in the project settings, the application does not choose them. These routes are closed to agents (403).

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /workspaces/{slug}/projects/{projectId}/intake` | | `{ intake: BugIntake \| null }` |
| `POST /workspaces/{slug}/projects/{projectId}/intake` | | `{ intake: BugIntake, token }`; turns intake on or issues a new token, the old one stops working |
| `PATCH /workspaces/{slug}/projects/{projectId}/intake` | `{ statusId?, labelIds? }` | `{ intake }`; intake is not on — 404 |
| `DELETE /workspaces/{slug}/projects/{projectId}/intake` | | 204, the link stops working |
| `POST /intake/{token}` | `BugReport` | 201 `{ identifier }`; no sign-in, the token is the access |

```ts
type BugIntake = { statusId: string; labelIds: string[]; issuedAt: string }; // labels by name
type BugReport = {
  title: string;                                       // 1–255 characters
  description?: string;                                // up to 20,000 characters
  details?: Record<string, string | number | boolean>; // up to 30 fields: a name up to 60 characters, a string up to 500
  screenshots?: string[];                              // up to 3: PNG, JPEG or WebP in base64 or a data: URL, up to 5 MB each
};
```

- The token is 32 random bytes in base64url, the database has only its SHA-256. The API returns it once, the site builds
  the link `{site origin}/api/v1/intake/{token}`. The site answers it with `Access-Control-Allow-Origin: *`, so that a
  bug can be sent from a browser game too.
- A new intake puts bugs where a new issue without a status goes, and without labels. The status of an intake cannot be
  deleted until it is replaced (409); a deleted label is simply removed from the intake.
- The issue is created in the project of the intake. The description is the application's text, then a table of
  `details` in the order of field names, then the screenshots: files of the issue `screenshot-1.png` and so on (see
  "Attachments"). Body fields other than those listed are not read.
- The author is a user of the workspace with `kind: "intake"` and the name "Intake". It is created with the first
  bug or request of a client, is not a member, is never an assignee and does not sign in with a key.
- No more than 60 bugs per project per hour, after that 429 `too_many_requests`: the token is inside the game, anyone
  can get it out. Screenshots without a connected storage are 409.
