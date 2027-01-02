# Domovoi API

The contract between `backend/` (Rust), the site `frontend/` and the tray agent `desktop/`. It changes in one commit
with both sides.

The base path is `/api/v1`. Bodies and responses are JSON, fields are in camelCase, times are RFC 3339 UTC, dates
without a time are `YYYY-MM-DD`, record ids are UUIDs. An error:

```json
{ "code": "not_found", "message": "Issue not found." }
```

`message` is English text for the interface, without technical details; the site shows its translation, found by the text itself. Codes: `unauthorized` (401), `plan_limit` (402,
"Plans and payment"), `forbidden` (403), `not_found` (404), `bad_request` (400), `conflict` (409), `too_large` (413),
`unfit` (422, "Articles": the work does not fit, `details` says where, the same in every language), `too_many_requests` (429), `internal` (500).

## Who is calling

| Who | Header | How it is checked |
| --- | --- | --- |
| Person | `Authorization: Bearer <access token>` | the token comes from `POST /auth/login` ("Your own server") and is looked up by its SHA-256; neither the token nor its session has expired |
| Agent | `Authorization: Bearer dmv_<43 base62 characters>` | the key is looked up by its SHA-256; the key is not revoked, the agent is not turned off |

A person is a `users` row with `kind = "human"`. It is made together with the account, `account_id` is the person's
email. `name` is empty at first: the site asks for the name at the first sign-in.

An agent is a `users` row with `kind = "app"` and belongs to one workspace. Its key gives access to that workspace only,
without managing members, invites, agents and statuses (403).

An AI assistant of the owner has a key of its own kind, `dma_…`, or, connected without an app, tokens `dmo_…` that work only at
`/mcp`. It sees only the projects chosen for it: "Assistants" and "Connector".

People have two roles in a workspace: `owner` and `member`. An owner can also change the workspace, members, invites and
agents. The last owner can be neither removed nor demoted.

The site admin is the first account of the server. The routes in "Admin pages" are open to the admin; the role does not
let anyone into other people's workspaces.

The hosted site has a sign-in service of its own, switched on by `AUTH_BACKEND_URL`. There a person's token is checked
with `POST {AUTH_BACKEND_URL}/api/v1/internal/tokens/inspect` and `X-Service-Token`: it needs `active: true`,
`claims.tokenType == "access"`, `profile.projectCode == AUTH_PROJECT_CODE` and `profile.status == "active"`. The answer
is cached for 30 seconds by the hash of the token. The first request makes the `users` row, `account_id` is `account.id`
from the answer, and no email or other data of the service is stored. The role `admin` of the profile makes an admin of
the site; the backend does not store it, so a change takes effect within 30 seconds.

## Shared objects

```ts
type User = { id: string; name: string; kind: "human" | "app" | "intake" }; // intake — "Intake": it sends bugs and requests of clients
type Member = User & { role: "owner" | "member" | "app"; joinedAt: string };

type StatusType = "backlog" | "unstarted" | "started" | "completed" | "canceled";
// agentId — only in Bootstrap and only in the status of an agent, see "Statuses"
type Status = { id: string; name: string; type: StatusType; position: number; agentId?: string };

type Label = { id: string; name: string; color: LabelColor; icon: LabelIcon }; // the names are in "Labels"

type ProjectState = "planned" | "started" | "paused" | "completed" | "canceled";
type ProjectType = "game" | "app" | "site" | "other";
type GamePlatform = "steam" | "roblox" | "epic" | "gog" | "itch" | "playstation" | "xbox" | "nintendo"
                  | "app_store" | "google_play" | "browser";
type GameEngine = "godot" | "unity" | "unreal" | "roblox" | "gamemaker" | "construct" | "defold" | "cocos" | "bevy"
                | "phaser" | "three_js" | "renpy" | "rpg_maker" | "custom"; // custom — an engine of one's own
type Framework = "next_js" | "react" | "vue" | "nuxt" | "svelte" | "angular" | "astro" | "flutter" | "react_native"
               | "electron" | "tauri" | "swiftui" | "jetpack_compose" | "django" | "laravel" | "rails" | "wordpress";
type Language = "typescript" | "javascript" | "python" | "rust" | "go" | "c_sharp" | "cpp" | "c" | "java" | "kotlin"
              | "swift" | "dart" | "gdscript" | "luau" | "lua" | "php" | "ruby" | "elixir";
type Project = {
  id: string; name: string; description: string; state: ProjectState;
  build: { identifier: string; stage: BuildStage } | null;
  type: ProjectType | null; platforms: GamePlatform[]; // only a game has platforms
  engine: GameEngine | null; framework: Framework | null; // only a game has an engine, only an app or a site has a framework
  languages: Language[]; repository: string | null; // an https:// link
  color: LabelColor; icon: LabelIcon; // the same names as for labels
  lead: User | null; targetDate: string | null; createdAt: string; updatedAt: string;
  issueCount: number; completedIssueCount: number; // completed: a status of the type completed; canceled counts in neither
  ships: boolean;                                  // releases are set up or there has been one, see "Releases"
  testBuilds: boolean;                             // the same for "Test builds"
  branches: boolean;                               // a computer has told of its branches ("Branches")
  agentIds: string[];                              // the agents that take issues of the project, see "Statuses"
};

// 0 — no priority, 1 — urgent, 2 — high, 3 — medium, 4 — low (as in Linear)
type Priority = 0 | 1 | 2 | 3 | 4;

type IssueBrief = { id: string; identifier: string; title: string; status: Status };

// Project fields that a person chooses: type, engine (games), framework (apps and sites), languages and platforms (games)
type ProjectStack = {
  type: ProjectType | null; engine: string | null; framework: string | null; languages: string[]; platforms: string[];
};

type Issue = {
  id: string; identifier: string; // "<workspace.key>-<number>"
  number: number;
  title: string; description: string; // Markdown
  status: Status; priority: Priority;
  light: boolean | null; // load on the computer: true — light, false — usual, null — an agent has not determined it yet;
                         // see "How agents work"
  requires: string[]; // what a computer has to have for its agents to work on it, see "What an issue requires"
  assignee: User | null; creator: User;
  role: { id: string; name: string; skill: Skill } | null; // whose work it is, see "Team"
  // performers — for agents only: who may do it, the best first; roleId: null — given to the agent by name
  performers?: { id: string; model: string; roleId: string | null }[];
  labels: Label[];
  // stack — only on a single issue (GET …/issues/{id}, MCP get_issue): what the project is made with, agents stick to it
  // rules — there too, if the project has any: "Rules for agents"
  project: { id: string; name: string; stack?: ProjectStack; rules?: string } | null;
  parent: IssueBrief | null; childCount: number;
  client: { contact: { id: string; name: string } | null; // whom it is for; null: nobody, see "Whom an issue is for"
            deal: { id: string; identifier: string; title: string; projectId: string } | null } | null;
  blockedBy: IssueBrief[]; // the issues it waits for, by number, closed ones too; see "Dependencies"
  requests?: RoleRequest[] | null; // only on a single issue: what its agents have asked other roles for, see "Requests between roles"
  dueDate: string | null; sortOrder: number;
  createdAt: string; updatedAt: string; completedAt: string | null; canceledAt: string | null;
  commentCount: number;
  kind: "task" | "goal" | "evaluation" | "measurement" | "video" | "model" | "animation" | "set" | "asset" | "reference"
      | "post"  // an issue with a Telegram post, see "Telegram posts"
      | "deal"; // see "Deals"
  goalProgress: { done: number; total: number } | null; // goals only
  scores: number[] | null; // scores from the latest project evaluation report
  evaluateProject: boolean; // a separate issue for evaluating the project
  measure: boolean; // a project measurement, see "Measurements"
  questionId: string | null; // the agent's comment that waits for a person's answer; see "Questions"
  video: VideoMark | null; // the video's stage and who is responsible for it, see "Videos"
  model: ModelMark | null; // the stage and who is responsible for it, see "3D models"
  article: { stage: ArticleStage } | null; // see "Articles"

  deal: DealMark | null; // the stage and whom it waits for, see "Deals"
  postStage: PostStage | null; // Telegram posts only, see "Telegram posts"
  recurrence: { id: string; schedule: Schedule } | null; // what created it on a schedule, see "Recurring issues"
  deletesAt: string | null; // archived issues only: when it will be deleted, see "Archive"
  unseen?: true; // in the list only: done and not seen, see "Seeing completed issues"
};

type Comment = {
  id: string; issueId: string; parentId: string | null; // replies are one level deep, as in Linear
  author: User; body: string; createdAt: string; editedAt: string | null;
  evaluation: boolean; // the evaluator's summary report
  report: (Pick<Evaluation, "kind" | "scores"> & { note?: string }) | null;
  mentions: User[]; // enabled agents that the text calls, in order; see "Mentions"
  retry: boolean; // the agent has stopped by itself, see "Stopped agents"
};

// A file of an issue, see "Attachments"
type Attachment = {
  id: string; fileName: string; contentType: string; size: number; author: User; createdAt: string;
  markdown: string;           // insert it into a text to show the file
  url: string | null;         // to open; only for images, video and audio
  downloadUrl: string | null; // to download; both links are signed, live 12–18 hours and stay the same within 6 hours
};

type Activity = {
  id: string; actor: User; createdAt: string;
  kind: "created" | "title" | "description" | "status" | "priority" | "assignee"
      | "labels" | "project" | "parent" | "due_date"
      | "blockers" // numbers of the issues it waits for, separated by commas
      | "light" // load: "light" or "usual", from: null — before the first check
      | "requires" // systems and tags of computers, separated by commas
      | "role" // the role of the team
      | "client" // the name of the contact or the number of the deal
      | "stage" | "version"; // the stage and version number of a video or a 3D model, the stage of a deal
  from: string | null; to: string | null; // names for display: status, assignee, project…
};
```

## Profile and workspaces

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /me` | | `{ user: User, admin: boolean, workspaces: {id, slug, name, role}[], selfHosted: boolean, api: number, version: string | null }` | everyone; an agent sees only its own workspace; `admin` — the site admin |
| `PUT /me/appearance` | `Appearance` (below) | `Appearance` | a person, only their own profile |
| `PATCH /me` | `{ name }` (1–80 characters after trim) | `{ user }` | a person |
| `POST /workspaces` | `{ name, slug, key }` | `{ workspace: {id, slug, name} }` | a person |
| `GET /workspaces/{slug}` | | `Bootstrap` (below) | member, agent |
| `PATCH /workspaces/{slug}` | `{ name }` | `{ workspace }` | owner |

`slug`: `^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$`, unique (409 "This address is already taken."). Creating a workspace makes
the person its owner. `key` (`^[A-Z][A-Z0-9]{1,6}$`) starts the issue numbers (`DOM-12`) and never changes. The default
statuses are Backlog (backlog), Todo (unstarted), In Progress (started), Testing (started), In Review (started), Done
(completed), Canceled (canceled). A workspace starts with the labels Bug (red, bug), Feature (violet, sparkle) and
Improvement (blue, arrow-up). The names are the same as in Linear: the agents' processes rely on them, a person can
rename them.

```ts
type Appearance = {
  avatar: string; // auto, a portrait number as a string from "1" to "8", or data:image/png;base64,…
  theme: "plain" | "stars" | "waves" | "dawn";
  animated: boolean;
};
type Bootstrap = {
  workspace: {
    id: string; slug: string; name: string; key: string;
    archive: { archiveAfter: number; deleteAfter: number }; // in days, see "Archive"
  };
  role: "owner" | "member" | "app";
  viewer: User;
  statuses: Status[];   // by position, the columns of the board
  members: Member[];    // people and enabled agents
  appearances: Record<string, Appearance>; // by member id, an empty object for agents
  labels: Label[];      // by name
  projects: Project[];  // by updatedAt desc
  pinned: string[];     // ids of the projects that the caller pinned; empty for agents
};
```

The avatar and the look of all comments and replies are shared by all workspaces of a person. Until a person chooses a
look, they are not in `appearances`, and the site draws a portrait by id and a plain comment. For a picture of one's own
the site crops a square from the center and sends a static PNG of 96 × 96 pixels (up to 65,536 base64 characters). The
API checks the image and stores it without metadata. Choosing a portrait replaces the picture, `auto` brings back the
original portrait.

The workspace in a path is always its `slug`. A workspace where the caller is not a member answers 404.

### Plans and payment

A plan belongs to a person and covers all workspaces that the person pays for. A workspace is paid for by its first
owner (by the time of joining), and after they leave, by the next one.

| Plan | 1 month (30 days) | 6 months (180 days) | 1 year (365 days) | Files | Issues |
| --- | --- | --- | --- | --- | --- |
| `free`, "Free" | $0 | $0 | $0 | 1 GB | 100 |
| `pro`, "Pro" | $20 | $100 | $200 | 20 GB | unlimited |
| `studio`, "Studio" | $100 | $500 | $1,000 | 200 GB | unlimited |

- A new person gets `free`. Those who came before plans appeared have `studio` forever and without payment
  (`users.gift_plan`).
- 1 GB is 1,000,000,000 bytes. Files of issues and analyses, versions of videos, stage files and the knowledge of projects count, archived ones
  too. An unfinished upload takes up its declared size and is deleted after 13 hours.
- All issues count except archived ones and videos taken from a YouTube channel (`imported`): those do not show among
  issues.
- Over the limit a new issue and a new file get 402 `plan_limit`, whoever creates them: a person, an agent, bug intake,
  a request form or a connected service. A recurring issue waits until there is room. Everything created earlier stays and can be
  changed.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /me/billing` | | `Billing` | a person, only their own plan |
| `POST /me/billing` | `{ plan, intervalMonths, price, currency, email, renewalAccepted, workspace }` | `{ url }` — the page to pay on | a person |
| `DELETE /me/billing` | | 204, renewal is turned off | a person |

```ts
type Billing = {
  plans: {
    id: "free" | "pro" | "studio"; name: string; price: number; sixMonthPrice: number; yearPrice: number;
    storage: number; issues: number | null;
  }[];
  plan: "free" | "pro" | "studio"; // the largest of the active ones
  usage: { storage: number; issues: number }; // bytes and issues
  subscription: {
    plan: string; email: string; price: number; currency: "USD" | "RUB";
    intervalMonths: 1 | 6 | 12; paidUntil: string; renews: boolean;
  } | null; // null without a payment
  available: boolean; // the server takes payments, only on the hosted site
};
```

- Send `intervalMonths` (1, 6 or 12), `currency: "USD"` and the full price for that period in `price`.
  The server checks the total against the plan's `price`, `sixMonthPrice` or `yearPrice`, respectively.
  Omitting the interval selects one month. Existing subscriptions keep their price, currency and renewal interval.
- `email` is for the receipt, `renewalAccepted` must be `true`, `workspace` is the `slug` whose settings the
  person returns to: `/w/{slug}/settings?tab=plan&payment=pro` (or `studio`), after a refusal `payment=failed`. The
  address says nothing about the payment: the API asks the payment service of the hosted site, once a minute and at every
  `GET /me/billing` while a recent order is not paid.
- Only a plan larger than the active one can be bought, otherwise 409. It takes effect right after the payment, and
  renewal of the previous subscription is turned off. The rest of the previous term is neither refunded nor credited.
- If the payment service did not start the payment or its page is not ready yet, the answer is 409. Where payments are
  not taken, 409 as well.
- After renewal is turned off the plan stays active until `paidUntil`. A failed charge is repeated within a day, so a
  renewing plan stays active for two more days after `paidUntil`. A full refund ends the plan, within an hour of it.
- On your own server the plan is `own`, without limits, and there is nothing to pay for.

### Telegram notifications

The bot writes to a person when something waits for their decision. Only people can use it, each sets up their own
profile.

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /me/telegram` | | `TelegramSettings` |
| `POST /me/telegram` | | `{ url }` — a one-time link to the bot, valid for 15 minutes |
| `PATCH /me/telegram` | `{ enabled }` | `TelegramSettings`; 409 if Telegram is not connected |
| `DELETE /me/telegram` | | 204, the link to the chat is removed |

```ts
type TelegramSettings = {
  available: boolean;     // the server has a bot
  account: string | null; // @username or the name in Telegram, null — not connected
  enabled: boolean;
};
```

A chat is connected by the command `/start <code>`, which Telegram sends to the bot from the link. A new link cancels
the previous one, a connected chat stays until Start is pressed. How the person signs in does not matter: sign-in
neither stores nor returns a Telegram ID.

Every 5 seconds the API looks for what waits for people and writes about each thing once. The recipients are the people
to whom the site shows "Waiting for you":

| What waits | For whom |
| --- | --- |
| An agent's question (`questionId`) | all members of the workspace |
| A stage of a video or a 3D model, except `idea` | the responsible person, or everyone if there is none |
| A deal in `new` without an agent to sort it out or in `sorted` | its owner, or everyone if there is none |
| A deal whose `remindAt` has come | its owner, or everyone if there is none |
| `analysis_review` and `references_review` of a project | the person who created the project |
| A finished project (`done`), the link leads to the issue with the result | the person who created the project |
| Worse metrics, if the project has scheduled measurements on (see "Measurements") | all members of the workspace |

The message has what waits, the number and title of the issue and a button with a link; the text of the question is not
in it. For a measurement it has the project and the metrics instead of an issue. The markup is Telegram HTML.

Nothing is sent about what started before connecting or turning on, started more than a day ago or is already resolved,
or about a stage that the person set themselves. If a person has blocked the bot, their chat is disconnected.

When the wait is over (the question is answered, the stage has changed, the issue or project is archived) the bot
deletes its message, and only what still waits stays in the chat. If the same thing waits for the person again, a new
message comes. Messages about a finished project and about measurements stay. Telegram does not let a bot delete
messages older than 48 hours.

## Members and invites

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `PATCH /workspaces/{slug}/members/{userId}` | `{ role: "owner" \| "member" }` | `{ member }` | owner |
| `DELETE /workspaces/{slug}/members/{userId}` | | 204 | owner; a member can remove themselves |
| `GET /workspaces/{slug}/invites` | | `{ invites: {id, createdAt, expiresAt, createdBy: User}[] }` | owner |
| `POST /workspaces/{slug}/invites` | | `{ invite: {id, token, expiresAt} }` | owner |
| `DELETE /workspaces/{slug}/invites/{id}` | | 204 | owner |
| `GET /invites/{token}` | | `{ workspace: {slug, name}, expiresAt }` or 404 | a person |
| `POST /invites/{token}/accept` | | `{ workspace: {id, slug, name} }` | a person |

An invite is a link for 7 days that works many times until it is revoked. The SHA-256 of the token is stored; the token
itself (32 bytes in base64url) is returned only on creation. The site builds the link `/invite/{token}`. Accepting an
invite as a member succeeds and changes nothing. A removed member stays the author of their issues and comments; the
issues assigned to them lose their assignee.

## Statuses

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `POST /workspaces/{slug}/statuses` | `{ name, type }` | `{ status }` at the end of its group | a person who is a member |
| `PATCH /workspaces/{slug}/statuses/{statusId}` | `{ name?, type?, position? }` | `{ status }` | a person who is a member |
| `DELETE /workspaces/{slug}/statuses/{statusId}` | `{ moveTo?: statusId }` | 204 | a person who is a member |

Statuses are shared by the workspace. A status name is unique, ignoring case. A workspace always keeps at least one
status of each of the types `unstarted`, `completed` and `canceled`: the last such status cannot be deleted and cannot
change its type (409). A status with issues is deleted only with `moveTo` (another status), otherwise 409. A status
chosen in the settings of how agents work cannot be deleted until it is replaced there (409).

Every agent has a status of its own, of the type `unstarted`, with `agentId`: an issue moved there is given to that agent.
The API makes it together with the agent, renames it with the agent (a number is added if the name is taken) and deletes it
with the agent: its issues move to the first other `unstarted` status. People may only change its `position`; another name
or type and deleting it are 409. It does not count as the status of the type `unstarted` a workspace has to keep.

- An issue may be in the status of an agent only where the agent takes issues: the agent is turned on, the project is open
  to agents and not archived, and a computer that works on the project has reported the agent's program (or none has
  reported yet). `takes` in the database decides that, `Project.agentIds` is its answer, and the site shows the statuses of only
  these agents for an issue of the project. Creating an issue there or moving it otherwise, or without a project, is 400.
- With the move the agent becomes the assignee, whoever was it before.
- Nobody takes issues from the other `unstarted` statuses, whoever is their assignee.

## Labels

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `POST /workspaces/{slug}/labels` | `{ name, color?, icon? }` | `{ label }`; an existing one with the same name (ignoring case) — 409 | member, agent |
| `PATCH /workspaces/{slug}/labels/{labelId}` | `{ name?, color?, icon? }` | `{ label }` | member |
| `DELETE /workspaces/{slug}/labels/{labelId}` | | 204, the label is removed from all issues | member |

Labels are shared by the workspace, a name has 1–40 characters. Without `color` and `icon` a new label is `gray` and
`tag`, and so is a label created by name when an issue is saved. An unknown color or icon name is 400. The lists of
names are in `backend/src/labels.rs`, the drawings and colors are on the site (`lib/labels.ts`,
`components/label.module.css`); add a new name in both places.

- `LabelColor`: `gray`, `brown`, `red`, `orange`, `yellow`, `green`, `teal`, `blue`, `violet`, `pink`.
- `LabelIcon`: `tag`, `bug`, `sparkle`, `arrow-up`, `bolt`, `flame`, `star`, `heart`, `flag`, `bookmark`, `target`,
  `rocket`, `bulb`, `flask`, `brush`, `wrench`, `code`, `database`, `globe`, `eye`, `document`, `security`, `analytics`,
  `devices`, `cloud`, `payment`, `email`, `profile`, `clock`, `notifications`, `help`, `ban`, `project`, `home`,
  `gamepad`, `music`, `camera`, `video-clip`, `library`, `commands`.

## Analysis of ideas, markets and decisions

Ideas and markets need no project. A decision is analyzed for a project in the current workspace. Every request creates
a separate report. A finished report and its input cannot be changed. Events come through the common stream of changes.

The paths below start with `/workspaces/{slug}/analyses`.

| Who | Request | Result |
| --- | --- | --- |
| A person | `POST` with `Brief & {attachmentIds?: string[]; agentId?: string}` | `{id}` of the new request |
| A person | `GET` | `{analyses: Summary[]}`, newest first |
| A person | `GET /{id}` | `Summary & {brief: Brief, sections: Sections or null, attachments: Attachment[]}`. The sections open all together at `done` |
| A person | `PUT /{id}/agent` with `{agentId: string or null}` | The report, as in `GET /{id}`. `null` — any enabled agent. The API no longer accepts an attempt that another agent has started, a `failed` report goes on from the stage where it stopped. For a finished report — 409 |
| A person | `DELETE /{id}` | 204, deletes the request at any stage together with its sections, attachments and runs |
| An agent | `POST /missing` with an array of UUIDs from the local history and active runs | An array of those UUIDs that are no longer in the workspace |
| An agent | `GET /queue?market=true&decision=true&optionalDomain=true&attachments=true&agents=true` | `{jobs: {id, stage, attempt, agentId}[]}`, the available stages in the order they came in, the first attempt is 0 |
| An enabled agent | `POST /{id}/claim` with `{stage}` | `{claim, brief, sections, attachments}` with the UUID of the attempt and the sections collected so far |
| The same agent | `POST /{id}/result` with `{stage, claim, result, later?}` | 204, for someone else's or an expired attempt — 409. `result: null` — the attempt failed; with `later: true` it does not count: the agent cannot work now, for example it has used up its subscription limit |

```ts
type ProductType = "game" | "site" | "app" | "other";
type Brief =
  | {name: string; type: ProductType; idea: string; focus: string; domain?: string; source?: {marketId: string; niche: number}}
  | {mode: "market"; type: ProductType; topic: string; platform?: string; focus?: string}
  | {mode: "decision"; projectId: string; change: string; current?: string; focus?: string};
type Summary = {
  name: string; type: ProductType; mode: "idea" | "market" | "decision"; focus: string | null;
  id: string; createdAt: string; finishedAt: string | null; agentId: string | null; assigneeId: string | null;
  stage: "naming" | "market" | "strategy" | "landscape" | "preferences" | "opportunities"
    | "context" | "comparison" | "conclusion" | "done" | "failed";
  deletesAt: string | null; // archived reports only: when it will be deleted, see "Archive"
};
type Evidence = {title: string; detail: string; url: string};
type Highlights = {takeaway: string; nextStep: string; confidence: string};
type Economics = {missing: string} | {
  offer: string; unit: string; currency: string; price: number; unitCost: number; fixedCosts: number;
  sales: [number, number, number]; assumptions: string; sources: Evidence[];
  assumed?: ("price" | "unitCost" | "fixedCosts" | "sales")[];
};
type Level = 0 | 1 | 2 | null;
type Match = {audience: Level; need: Level; offer: Level; price: Level; same: string; difference: string};
type IdeaReport = {
  naming: {
    verdict: "collision" | "similar" | "clear" | "unknown";
    summary: string; scope: string; checks: Evidence[]; alternatives: string;
    domains: {domain: string; status: "registered" | "missing" | "unknown"; url: string; checkedAt: string}[];
  };
  market: {
    verdict: "crowded" | "moderate" | "sparse" | "unknown";
    summary: string; audience: string; demand: string; gap: string; limits: string; signals: Evidence[];
    competitors: {
      name: string; overlap: string; price: string; signal: string; weakness: string; url: string; match?: Match;
    }[];
  };
  strategy: {
    highlights?: Highlights; economics?: Economics;
    recommendation: string; confidence: string; firstStep: string;
    directions: {title: string; change: string; reason: string; risk: string; test: string}[];
  };
};
type MarketReport = {
  landscape: Omit<IdeaReport["market"], "competitors"> & {
    coverage: {scope: string; total: number | null; examined: number; url: string | null};
    competitors: (IdeaReport["market"]["competitors"][number] & {
      activity: {metric: string; value: number; period: string; url: string} | null;
    })[];
  };
  preferences: {
    method: string; axes: string[]; pains: Evidence[];
    reviews: {product: string; detail: string; url: string; likes: number[]}[];
  };
  opportunities: IdeaReport["strategy"];
};
type DecisionOption = {benefit: string; drawback: string; cost: string};
type DecisionReport = {
  context: {baseline: string; goal: string; assumptions: string; evidence: Evidence[]};
  comparison: {
    current: DecisionOption; proposed: DecisionOption;
    impact: {audience: string; current: string; proposed: string}[];
  };
  conclusion: {
    highlights?: Highlights;
    verdict: "keep" | "change" | "test"; recommendation: string; confidence: string;
    counterargument: string; experiment: string; adoptIf: string; stopIf: string;
  };
};
type Sections = IdeaReport | MarketReport | DecisionReport;
```

In the last section the agent passes short conclusions in `highlights`. For an idea or a chosen niche it also passes
`economics` for the first 12 months after launch. Old versions may leave out both fields. The calculation is always
needed: if the author gave no price, budget or sales plan and there are no sources, the agent makes a reasoned
assumption and lists such fields in `assumed`. The variant `{missing}` comes only from old versions of the app.

In the analysis of an idea a competitor may have `match`: how close it is to the idea in audience (`audience`), job or
genre (`need`), solution or mechanics (`offer`) and price (`price`). 2 — the same, 1 — partly the same, 0 — different,
`null` — unknown. `same` is what they have in common, `difference` is how the idea differs. Old versions leave the field
out.

The calculation takes one currency (three capital Latin letters), a price per unit above zero, variable costs per unit
and fixed costs per year including the launch. Costs cannot be negative. Amounts have up to two decimal places. `sales`
takes three whole non-negative sales volumes in ascending order. The agent explains its assumptions and gives up to 20
sources. If the author gave all the data, the list of sources may be empty. The site counts revenue as the price
multiplied by the volume. For profit before tax, the fixed costs and the variable costs of all sales are subtracted from
revenue.

Each of the fields `idea`, `change`, `current` and `focus` takes up to 20,000 characters after trimming whitespace at
the ends. The limit applies to each field separately. One character is one Unicode code point.

Before creating a report, upload up to 10 files of any format, up to 500 MB each, through
`POST /workspaces/{slug}/attachments` and `complete` (see "Attachments"). Pass their UUIDs in `attachmentIds`. In one
transaction the API creates the analysis and attaches only the author's completed drafts in this workspace. If a file is
unavailable, already attached or listed twice, the whole request is rejected with 400. For a repeated analysis the files
are uploaded again.

The agent for an analysis is chosen in `agentId`: it must be an active agent of the workspace, otherwise 400. Without it
any enabled agent takes each stage. With it only the chosen agent takes all the stages, the others get 409 on `claim`.
`Summary.assigneeId` is the chosen agent, `agentId` is the one working on the current stage. An app that supports the
choice reports `analysisAgent: true` in `PUT /computer` and adds `agents=true` to the queue request. Without this
parameter reports with a chosen agent do not get into the queue. In the queue `agentId` holds the chosen agent or
`null`.

For requests with files the app reports `analysisAttachments: true` in `PUT /computer` and adds `attachments=true` to
the queue request. On every run it downloads the attachments to a separate temporary folder and gives the agent local
paths. Signed links do not get into the prompt. After the run the app deletes the folder.

Deleting a report removes it from the queue. A late result gets 409, sending the history again does not bring the runs
back. Files are deleted through `removed_files`. When syncing, the app checks UUIDs through `/missing`, stops deleted
analyses and clears their history and logs. Linked projects and separate reports stay. A build loses its `analysisId`,
and an idea created from a deleted market analysis loses its `source` together with the snapshot of the niche.

Finished reports go to the archive on their own and are deleted from there with the same consequences as `DELETE`
("Archive"). They are not in `GET`, `GET /{id}` returns them.

A decision analysis requires the project id and the change (`change`). The description of the current option (`current`)
and the criteria for choosing (`focus`) are empty by default. On creation the API takes from the project `brief.type`
(`other` if the type is not set) and `brief.project` with the fields `name`, `description`, `state`, `platforms`,
`engine`, `framework`, `languages`. This snapshot is returned on reading and at every stage. In the history `name` is
the name of the project at the time of the launch, `focus` is the first 500 characters of the change. On a repeated
launch the site sends only the fields of the request. The API checks the project again and saves fresh data.

`context.evidence` takes verifiable examples with public links or an empty array, `comparison.impact` takes at least one
group of users or one situation. The options are compared by the same criteria. In `conclusion` the agent recommends
keeping the current option (`keep`), making the change (`change`) or testing it first (`test`). It gives the conditions
for adopting and for giving up. All three sections have a limit of 1,200 characters per text field and 20 entries per
array.

The stages go in the order of the report's fields. Without parameters the queue returns only ideas with a domain. The
flags `market=true` and `decision=true` add the market and decision modes independently. Support for them is marked in
`PUT /computer` with the fields `marketAnalysis: true` and `decisionAnalysis: true`. To get ideas without a domain as
well, the app passes `optionalDomain=true` in the queue request and reports support for it with `optionalDomain: true`
in `PUT /computer`.

A market needs a type and an area (`topic`, up to 120 characters). The platform (up to 120 characters) and the details
can be left out, the API returns empty strings. In the history `name` joins the area and the platform. The field `focus`
in the history returns the first 500 characters of the details for a market and `null` for ideas.

In a market overview `total` is the size of the catalog under the filters or `null`, `examined` is the number of
products studied. Up to 20 of them are shown as examples in the comparison. If the activity metric is unknown, pass
`activity: null`. For links to games in the Steam store the app asks Steam for the current number of players and
examples of reviews. `preferences` holds up to 60 separate reviews. The numbers of qualities in `likes` go from 1 to the
number of axes (up to 6), without repeats. Each quality must appear at least once. The share of praise is counted over
all reviews, including those with an empty `likes`.

When moving from a market to an idea, the site passes in `source` the id of the report and the index of the niche in
`opportunities.directions`, starting from zero. The API checks that the report is finished, is about the same type of
product and belongs to this workspace. In responses to reads and when a stage is handed to an agent,
`brief.source.context` holds the market area (`topic`), the platform (`platform`), the audience (`audience`), the unmet
need (`gap`) and the chosen niche (`direction`) from the source report. Edits in the form apply only to the new idea.

An idea needs a name of up to 120 characters and a description. The details can be left empty. The base of the domain
can be left out or passed as an empty string. Then the API returns `domain: ""`, and the app skips the requests to the
registries and passes `domains: []` in the `naming` section. If the base is given, it has 1–63 lowercase Latin letters,
digits or inner hyphens. Each stage passes its section of `Sections` in `result`. Without sources the only verdict
allowed for a name or a market is `unknown`. There must be at least two directions of development. If a domain is given,
the app adds RDAP and WHOIS answers to the check of the name. The absence of a record (`missing`) does not guarantee
that the domain can be registered. A stage is held for 45 minutes. After a failure the app sends `result: null`. After
two such attempts in a row the analysis ends with the status `failed`. If the connection is lost, the stage returns to
the queue when the time runs out. An app that supports analysis passes `analyses: true` in `PUT /computer`. For a run of
the kind `analysis` the fields `issue` and `running[]` hold the UUID of the report.

## Projects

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

## Issues

`GET /workspaces/{slug}/issues` is a list `{ issues: Issue[] }` without `description` (an empty string; only project
evaluations have a description: their criteria depend on it). The filters are in the query, repeated parameters are OR,
different ones are AND:

| Parameter | Value |
| --- | --- |
| `project` | id or name of a project; `none` — without a project |
| `status` | id or name of a status |
| `statusType` | type of a status |
| `assignee` | id, `me` or `none` |
| `label` | id or name of a label |
| `priority` | 0–4 |
| `parent` | identifier of the parent (`DOM-12`) |
| `contact` | id of a contact, one; issues for its deals too |
| `deal` | id of a deal, one |
| `q` | a part of the title, ignoring case, or an identifier |
| `limit` | 250 by default, 500 at most |
| `offset` | how many issues to skip, 0 by default |
| `measurements` | agents only: `true` — add measurements |

The common list shows issues, goals, project evaluations, videos, 3D models, animations, sets and their assets. For
agents the list of work has regular issues and project evaluations, and with `measurements=true` measurements too: an
app that does not know about them would do a measurement as a regular issue. Agents get videos and models by stage. A
record of any type can be opened by its identifier.

For a new goal pass `goal: true`, in the CLI `domovoi create --goal`, in both MCP servers `goal`. `goal`,
`evaluateProject` and `measure` cannot be combined, and the type cannot be changed after creation. `goalProgress.total`
counts direct sub-issues without canceled ones, `done` counts the completed ones among them. The filters of the list do
not affect these numbers. The status of a goal is changed by hand. When a goal is deleted, its steps stay.

The order is the position of the status, then the priority (1, 2, 3, 4, then 0), then `sortOrder`, then `createdAt`.

| Method and path | Body | Response |
| --- | --- | --- |
| `POST /workspaces/{slug}/issues` | `{ title, description?, statusId?, priority?, light?, assigneeId?, role?, labelIds?, projectId?, parentId?, contactId?, dealId?, blockedByIds?, requires?, dueDate?, goal?, evaluateProject?, measure? }` | `{ issue }` |
| `GET /workspaces/{slug}/issues/{identifier}` | | `{ issue, children: IssueBrief[] }` |
| `PATCH /workspaces/{slug}/issues/{identifier}` | `{ title?, description?, statusId?, priority?, light?, assigneeId?, role?, labelIds?, projectId?, parentId?, contactId?, dealId?, blockedByIds?, requires?, dueDate?, sortOrder? }`; `null` clears a field | `{ issue }` |
| `DELETE /workspaces/{slug}/issues/{identifier}` | | 204; sub-issues lose their parent, files are deleted from the storage |
| `POST /workspaces/{slug}/issues/{identifier}/labels` | `{ name }` | `{ issue }`; a label that does not exist is created |
| `DELETE /workspaces/{slug}/issues/{identifier}/labels/{labelId}` | | `{ issue }` |
| `DELETE /workspaces/{slug}/issues/{identifier}/question` | | `{ issue }`; the answer is no longer needed |
| `GET /workspaces/{slug}/issues/{identifier}/activity` | | `{ activity: Activity[] }` by time |

A member and an agent can do everything in this table. The rules:

- `identifier` ignores case (`dom-12` = `DOM-12`). The number grows within the workspace and is never reused.
- Without `statusId` an issue goes to the first status of the type `backlog`, or `unstarted` if there is none.
- `completedAt` is set on moving to `completed`, `canceledAt` on moving to `canceled`; leaving these types clears them.
- The assignee is a member or an agent of this workspace. The parent is an issue of the same workspace; a cycle of
  parents is not allowed (400).
- `role` — the id or the name of a role in the team of the issue's project, `null` for none; an unknown one gives 400.
- `blockedByIds` — ids or numbers of the issues that this one waits for; it replaces the whole list, see "Dependencies".
- `contactId`, `dealId` — see "Whom an issue is for".
- `requires` — systems and tags of computers; it replaces the whole list, see "What an issue requires".
- A title has 1–255 characters, a description up to 100,000, a comment 1–50,000.
- Every change except `questionId` writes an `Activity` (one entry per field). `updatedAt` changes when the issue is
  edited, when an agent adds a comment or when an agent is called. People's discussion that calls no agent is kept in
  the comments and in the feed, but does not change `updatedAt` and does not interrupt an evaluation.
- `sortOrder` is a floating-point number; a new issue goes to the start of its group (the minimum in the status minus
  1).

### Batch changes

`POST /workspaces/{slug}/issues/batch` changes and deletes several issues in one request. This is how the site moves
selected issues to a status, changes their priority, assignee, project and labels, and deletes them.

```ts
type BatchInput = {
  // the issue number and any fields of the body of PATCH /issues/{identifier}
  update?: { identifier: string; statusId?: string; priority?: number; assigneeId?: string | null; ... }[];
  // issue numbers
  delete?: string[];
};
type BatchResult = {
  // the issues that were changed, in the order of update; those deleted by the same request are not here
  issues: Issue[];
  // code and message are the same as in the error of the same request for a single issue
  failed: { identifier: string; code: string; message: string }[];
};
```

A member and an agent can do the same as with a single issue, by the same rules. Changes are applied first, then
deletions. The whole batch is one transaction, so the stream of changes sends one event. Each issue has its own
savepoint: if an issue cannot be changed, only its edits are rolled back and it goes to `failed`, and the rest are
saved. One request takes no more than 500 issues including deletions, otherwise 400.

### Dependencies

An issue waits for the issues in `blockedBy` until each of them moves to a status of the type `completed` or `canceled`.
Until then the tray app does not take it at any step of the path but shows it in the queue, and a person can start it by
hand. Once the last one closes, the agent starts within a few seconds, so a chain of issues can be left overnight. It
gets to the end without a person if finished work comes to a completed status, for example through the checker of the
team.

- An issue can wait for any issue of the workspace, including a video, a 3D model or a goal. Videos, 3D models, deals and
  project builds themselves cannot be made to wait (400): agents take them by stage. Only a 3D model whose agent has asked
  another role for something waits for that, see "Requests between roles".
- An issue cannot wait for itself or for an issue that waits for it, including through others (400).
- A closed issue stays in `blockedBy`. If it is reopened, the dependent one waits again. A deleted one disappears from
  the list.
- A dependency does not stop a run that has already started, and agents answer comments on a waiting issue as usual.
- The API does not prevent changing the status and the assignee of a waiting issue. Apps that do not know `blockedBy`
  take it at once.

### Whom an issue is for

Work for a client, a demo for example, names the client: a contact, or a deal, and then the client is the contact of that deal.
The site shows such issues on the pages of the contact, the deal and its conversations.

- `contactId` is the id of a contact, `dealId` the id or the number of a deal; both at once give 400. `null` in either takes the
  client off. The CLI has `domovoi create --contact ID` and `--deal ID`, the connector `contact` and `deal`, `none` clears.
- A new issue with `dealId` and without `projectId` goes to the project of the deal.
- The contact gets into the project of its issue. A contact removed from a project leaves its issues there, and after a contact
  or a deal is deleted its issues stay without a client.
- A deal has a contact of its own and cannot be for somebody else (400).

### What an issue requires

Some issues cannot be done on just any computer: one needs macOS, another a certain version of a game engine. `requires` of an
issue lists systems (`macOS`, `Windows`, `Linux`) and tags of computers ("Workspace computers"). Only the agents of a computer that
has all of them work on the issue; an empty list means any computer.

- Letters are compared without case, and the issue keeps the name as the computer has it. A name that no computer of the workspace
  has gives 400: a typo would keep the issue waiting for good. What the issue required before may stay after the computer or
  its tag is gone.
- Which computer has what is decided by `lacks` in the database. The app gets the issues it cannot take in `lacks` of
  `GET …/leases`, shows them in the queue as `unfit` and does not start them, also by hand. A lease with `begins` gives 409 there.
- A write-up, sorting out a request of a client, a check of the load and a council need nothing of the computer, so any computer of the project does them. Work,
  replies to comments, evaluations, measurements and the stages of videos, 3D models and project builds go only where the
  requirements are met.
- The requirement does not give the project to another computer: if none of those that work on it fits, the issue waits, and the
  site says so on its page.
- A change does not stop a run that has already started. When the home of the issue ("A project on several computers") does not
  fit any more, it stops being the home, and the issue goes to a computer that does.
- Issues of a recurring one get `requires` of its template.

### Recurring issues

A recurring issue is a template and a schedule by which the API itself creates regular issues
(`backend/src/recurrences.rs`).

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /workspaces/{slug}/recurrences` | | `{ recurrences: Recurrence[] }`: the nearest first, paused ones at the end |
| `POST /workspaces/{slug}/recurrences` | `RecurrenceInput` | `{ recurrence }` |
| `PUT /workspaces/{slug}/recurrences/{id}` | the whole `RecurrenceInput` | `{ recurrence }` |
| `DELETE /workspaces/{slug}/recurrences/{id}` | | 204; the issues it created stay |

Everyone can read recurring issues, only people can change them: an agent gets 403.

```ts
type Schedule = {
  unit: "day" | "week" | "month";
  every: number;      // 1–99: every day, every 2 weeks
  weekdays: number[]; // 1 — Monday; weeks only, at least one
  startsOn: string;   // intervals are counted from this date, for months it gives the day of the month
  timeZone: string;   // an IANA name, for example Europe/Moscow
};
type RecurrenceInput = {
  title: string; description?: string; priority?: Priority;
  statusId?: string | null; // required, except for a measurement: the API chooses its status itself, null in the response
  measure?: boolean;        // each issue is a project measurement, see "Measurements"
  assigneeId?: string | null; labelIds?: string[]; projectId?: string | null;
  roleId?: string | null;   // see "Team"
  requires?: string[];      // see "What an issue requires"
  contactId?: string | null; dealId?: string | null; // whom each issue is for, one of the two; dealId in the response is an id
  schedule: Schedule; paused?: boolean;
};
type Recurrence = Required<RecurrenceInput> & {
  id: string;
  nextOn: string;           // the nearest day on the schedule
  issue: IssueBrief | null; // the last created issue of those not deleted
};
```

- An issue appears at the start of the day in `timeZone`, the API checks this once a minute. If today is a day of the
  schedule, it is created right on saving. The author of the issue is the one who created the recurring issue.
- While at least one issue of the recurring issue is open (its status is of a type other than `completed` and
  `canceled`), a new one is not created: the day is skipped, and `nextOn` moves to the next one. Closing an issue does
  not create a new one, it waits for its day.
- On one day a recurring issue creates no more than one issue, even if the schedule was changed. For the days when the
  API was not running, one issue appears.
- If a month does not have the needed day, the issue appears on its last day.
- Changes apply to the next issues. After a pause the schedule goes on from the current day.
- The status of a recurring issue cannot be deleted until it is replaced (409). An assignee who has left the workspace
  or is turned off is removed. The recurring issues of a project are deleted with it.
- Files cannot be attached to a recurring issue: a file belongs to one issue.


### Measurements

A measurement is an issue in which an agent takes numbers from a project: FPS and frame time of a game, loading speed of
a site, startup and memory of an app. What to measure is set by the type of the project and the list
[`measures.json`](../backend/src/measures.json), the agent does not change it. The numbers belong to the project: they
stay after the issue is deleted (`backend/src/measurements.rs`).

The issue is created with `measure: true`, `projectId` and `assigneeId` of an enabled agent (in the CLI
`domovoi create --measure`). The API chooses the agent's working status itself. The project must have the type `game`,
`site` or `app`, otherwise 400.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/measurements` | | `{ projects: MeasuredProject[] }`: projects with measurements or a schedule | everyone |
| `GET /workspaces/{slug}/projects/{id}/measurements` | | `ProjectMeasurements` | everyone |
| `PUT /workspaces/{slug}/projects/{id}/measurements/baseline` | `{ measurementId }`, `null` removes it | `ProjectMeasurements` | people |
| `DELETE /workspaces/{slug}/projects/{id}/measurements/{measurementId}` | | `ProjectMeasurements`; 404 while the agent is looking for the commit | people |
| `GET /workspaces/{slug}/issues/{identifier}/measurement` | | what to measure, `method` and the numbers of the last time, `search` | everyone |
| `POST /workspaces/{slug}/issues/{identifier}/measurement` | `MeasurementInput` | `{ done, search: Search[], measurement }` | the assigned agent |
| `POST /workspaces/{slug}/issues/{identifier}/measurement/culprits` | `{ culprits: Culprit[] }` | 204 | the assigned agent |

```ts
type Metric = {
  id: string; name: string;
  unit: "fps" | "ms" | "s" | "mb" | "kb" | "count" | "percent" | "score";
  better: "higher" | "lower";
  threshold: number; floor: number; // the smallest noticeable change: in percent and in units of the metric
  repeats: number; how: string;     // how many times to measure and how, for the agent
};
type Commit = { sha: string; subject: string }; // the full sha, 40 characters
type MeasurementInput = {
  commit: Commit;
  method?: string;        // what was used to measure and how; required the first time, without it the previous one stays
  newScenario?: string;   // why the scenario is different: a new series starts from this measurement
  values: Record<string, number[]>;  // all the repeats, from repeats to 50
  skipped?: Record<string, string>;  // why a metric is missing
};
type Search = {
  metric: string; better: Metric["better"]; unit: Metric["unit"];
  from: string; to: string;                        // the commits to search between
  before: number; after: number; boundary: number; // the boundary is in the middle: beyond it a build is already bad
};
type Culprit = { metric: string; commit?: Commit; before?: number[]; after?: number[]; note?: string };
type Against = { value: number; measurementId: string; verdict: "better" | "worse" | "same" };
type Measurement = {
  id: string; issue: string | null; agent: string; computer: string;
  line: string; scenario: number; scenarioNote: string | null; // measurements with the same line can be compared
  commit: Commit;
  values: Record<string, { value: number; low: number; high: number; before: Against | null; baseline: Against | null }>;
  skipped: Record<string, string>; culprits: Culprit[];
  createdAt: string; finishedAt: string | null; // null — the agent is looking for the commit
};
type ProjectMeasurements = {
  metrics: Metric[]; method: string | null; baselineId: string | null;
  schedule: Recurrence | null; measurements: Measurement[]; // oldest first
};
type MeasuredProject = {
  projectId: string; count: number; schedule: Recurrence | null;
  last: { createdAt: string; searching: boolean; worse: string[]; better: string[] } | null; // names of metrics
};
```

- Each metric of the list needs numbers or a reason in `skipped`, there can be no other metrics (400). An issue has one
  measurement, a second one is 409.
- The value of a metric is the median of the repeats. A change counts when it is no smaller than `threshold` and `floor`
  and the repeats of the two measurements do not overlap. The API decides, the agent sends only the numbers.
- Measurements of one series are compared: one project type, one scenario, one computer. Each is compared with the
  previous one that had this metric and with the baseline that a person chose.
- If it got worse and the commit is different, the response has `done: false`, and the agent looks for the commit by
  `search`. For each metric it sends one answer: the commit with repeats on the previous commit (`before`) and on the
  commit itself (`after`), or a `note` on why the commit was not found. The API does not accept a commit whose `before`
  is already beyond the boundary or whose `after` is not yet beyond it (400).
- A finished measurement leaves a comment with the result and moves the issue to the first status of the type
  `completed`.
- A scheduled measurement is a recurring issue with `measure: true`, one per project (409). If the agent is turned off
  or the project has no type, the day is skipped.
- While there is such a schedule and it is not paused, the bot writes in Telegram when any measurement of the project
  gets worse: right after the search for the commit, or without it if the search takes longer than three hours, and once
  more when the search is over. A gradual decline against the baseline counts too, once.
- An app that can measure reports `measurements: true` in `PUT …/computer`. During a measurement it starts no other
  runs.

## Releases

A release is one commit that the workspace's computers build and ship, each for its own system. How to set up a project
is described in [`releases.md`](releases.md).

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/projects/{id}/shipments` | | `ProjectShipments`, the last 30 releases, newest first | member |
| `POST /workspaces/{slug}/projects/{id}/shipments` | `{ sha, channel: string \| null, targets: string[] }` | `ProjectShipments` | owner |
| `POST /workspaces/{slug}/shipments/{id}/stop` | | `ProjectShipments` | owner |
| `POST /workspaces/{slug}/shipments/{id}/retry` | | `ProjectShipments` | owner |
| `GET /workspaces/{slug}/shipments/{id}/targets/{targetId}/log` | | `{ log }`: the last 60,000 characters of output | owner |
| `GET /workspaces/{slug}/shipments/queue` | | `{ targets: QueuedTarget[] }`: this computer's work | agent |
| `PUT /workspaces/{slug}/shipments/targets/{targetId}` | `{ attempt, state, step?, steps?, note?, outputs?, log? }` | 204 | agent |

```ts
type Commit = { sha: string; subject: string };
type ShipmentComputer = { id: string; name: string; online: boolean };
type ProjectShipments = {
  plan: {                          // null: no computer has found a .domovoi/release.json file in the project
    commit: Commit & { at: string };
    channels: string[];            // where you can release to; empty means there is one place, channel in the request is null
    targets: { name: string; os: "macos" | "windows" | "linux"; check: boolean; computer: ShipmentComputer | null }[];
    error: string | null;          // what is wrong with the file; targets is empty then
  } | null;
  shipments: {
    id: string; projectId: string; channel: string | null; commit: Commit; creator: User; createdAt: string;
    state: "running" | "done" | "failed" | "stopped";
    targets: {
      id: string; name: string; os: string; check: boolean; computer: ShipmentComputer | null;
      state: "waiting" | "approval" | "running" | "done" | "failed" | "stopped";
      step: number; steps: number; // the command being run, from 1; 0 means none yet
      note: string; outputs: Record<string, string>; // for example { BuildID: "123" }
      startedAt: string | null; finishedAt: string | null;
    }[];
  }[];
};
type QueuedTarget = {
  id: string; attempt: number; state: "waiting" | "approval" | "running"; projectId: string;
  sha: string; channel: string | null; name: string; os: string; check: boolean;
  results: Record<string, Record<string, string>>; // outputs of the platforms by name, for check
};
```

- An app that can release sends a `shipping` field in `PUT …/computer`: for every project that has the file,
  `{ project, commit: { sha, subject, at }, channels, targets: { name, os, check }[], error }`. A project without the
  file is not in the list, and apps without releases do not send the field at all. It has no commands: the API does not
  know them and does not pass them on.
- `plan` is the file in the newest commit that at least one computer has reported. `computer` is who will build the
  platform: a computer with its system and a folder for the project, first among those online, then the one the project
  is given to.
- A release starts from the commit the person saw: if `sha` is no longer the latest, the response is 409. It is also 409
  when the project already has a release running, the file has an error or there is no computer to build a platform. A
  channel or platform that is not in the file is 400.
- `check` is added to the release automatically and starts when all the other platforms are done.
- `approval` means the owner has not yet allowed these commands on that computer.
- `retry` puts only the failed and stopped platforms back to work, with a new `attempt`. The computer is chosen again.
- `PUT …/targets/{targetId}` responds with 409 if the release is stopped, the platform is already finished or `attempt`
  is out of date: the app then interrupts the commands.
- When a release finishes or fails, the bot writes in Telegram to the person who started it. It does not write about a
  stopped one.

## Test builds

A build for a person to try: one computer of the workspace makes it, and its app hands the result to the others over the
local network. How to set up a project is described in [`test-builds.md`](test-builds.md).

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/projects/{id}/test-builds` | | `ProjectTestBuilds`, the last 30 builds, newest first | member |
| `PUT /workspaces/{slug}/projects/{id}/test-builds` | `{ statusId: string \| null, builds: Record<string, string[]> }` | `ProjectTestBuilds` | owner |
| `POST /workspaces/{slug}/projects/{id}/test-builds` | `{ name }` | `ProjectTestBuilds`: the build is in line | owner |
| `GET /workspaces/{slug}/issues/{identifier}/test-builds` | | `{ builds: TestBuild[] }`: the last 30 builds with the issue | member, agent |
| `POST /workspaces/{slug}/test-builds/{id}/stop` | | `ProjectTestBuilds` | owner |
| `GET /workspaces/{slug}/test-builds/{id}/log` | | `{ log }`: the last 60,000 characters of output | owner |
| `GET /workspaces/{slug}/test-builds/queue` | | `TestBuildQueue`: this computer's work | agent |
| `PUT /workspaces/{slug}/test-builds/{id}` | `{ state, step?, steps?, note?, log?, commit?, size? }` | 204 | agent |
| `PUT /workspaces/{slug}/test-builds/{id}/copy` | `{ state: "waiting" \| "ready" \| "done", addresses?, port?, received?, note? }` | 204 | agent |
| `PUT /workspaces/{slug}/test-builds/{id}/copies/{computerId}` | `{ note }` | 204 | agent |

```ts
type ProjectTestBuilds = {
  plan: {                          // null: no computer has found a .domovoi/build.json file in the project
    commit: Commit & { at: string };
    builds: { name: string; os: "macos" | "windows" | "linux"; computers: ShipmentComputer[] }[]; // who can make it
    error: string | null;          // what is wrong with the file; builds is empty then
  } | null;
  rule: { statusId: string | null; builds: Record<string, string[]> } | null; // name of a build → ids of the computers that get it
  builds: TestBuild[];
};
type TestBuild = {
  id: string; projectId: string; name: string;
  state: "waiting" | "approval" | "running" | "done" | "failed" | "stopped";
  commit: Commit | null; computer: ShipmentComputer | null; // null until a computer takes the build
  step: number; steps: number; note: string;
  size: number;                    // bytes of the result
  createdAt: string; startedAt: string | null; finishedAt: string | null;
  issues: { identifier: string; title: string }[];
  copies: {
    state: "waiting" | "ready" | "done"; // ready: the computer listens for the result
    received: number; note: string; finishedAt: string | null; computer: ShipmentComputer;
  }[];
};
type TestBuildQueue = {
  builds: { id: string; projectId: string; name: string; os: string; state: "waiting" | "approval" | "running" }[];
  sends: {                         // results this computer has made and must keep until they are handed over
    id: string; computer: { id: string; name: string };
    to: { addresses: string[]; port: number; peer: string } | null; // null: it does not listen yet, or it is this computer
  }[];
  receives: {
    id: string; projectId: string; project: string; name: string; size: number; commit: string; issues: string[];
    from: { id: string; name: string; peer: string | null; online: boolean };
  }[];
};
```

- An app that can do this sends two fields in `PUT …/computer`: `testBuilds`, which looks like `shipping` from "Releases"
  with empty `channels`, and `peer`, the SHA-256 of its certificate in hex. The app makes a new certificate at every start.
  The commands and the path of the result stay in the project's file: the API does not know them.
- `PUT …/projects/{id}/test-builds` replaces the rule; empty `builds` remove it. `statusId: null` means only by hand. A
  status needs a project from `pushMain`, otherwise 400, as does a canceled status. When the chosen status is deleted, the
  rule stays with `null`.
- When an issue of the project changes to that status, whoever moved it, every build of the rule gets in line. A build that
  has not begun is shared by all the issues that come before it does. After a failed or stopped one, the next build of
  that name is for its issues too. Videos and Telegram posts start no builds.
- A build waits for any computer that has the system from the file and the project's folder. The first `PUT …/{id}` takes
  it, the others get 409. The computer then builds the newest commit of the main branch on the server and reports it in
  `commit`. 409 also means that the build was stopped: the app interrupts the commands.
- `done` creates `copies` for the computers of the rule. What was still on its way from older builds of that name is
  dropped: its `PUT …/copy` gets 409.
- The computer that gets the result listens and says so with `ready`, its addresses and the port. Only private and
  link-local IPv4 addresses are taken. The computer that made it connects to them and explains in `PUT …/copies/…` why it
  could not. A computer that made the build itself takes the result from its disk.
- The apps talk over TLS with a certificate on both sides, each accepts only the `peer` the API has told. `POST /<build>`
  with a list `{ path, size, exec? } | { path, link } | { path, folder: true }` responds with `{ has: (number | null)[] }`, the bytes of each file that
  are there already; `PUT /<build>/<number in the list>` brings the rest of a file, `POST /<build>/done` ends the transfer.
- A change of `received` alone does not produce `data: changed`: the site asks more often while a result is on its way.

## Branches

What is open in a project's repository and how the work got to its main branch. The apps read it from the project's folders;
the API gets names of branches and files, times and subjects of commits, never their content.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/projects/{id}/branches` | | `ProjectBranches` | member |
| `PUT /workspaces/{slug}/projects/{id}/branches` | `BranchReport` | 204 | agent |

```ts
type BranchCommit = { sha: string; at: string; subject: string }; // at: when it was written
type ProjectBranches = {
  read: {                          // null: no computer has told of the branches, the rest is empty then
    at: string;                    // when the computer was last heard of
    reached: boolean;              // false: the git server did not answer it, so this may be old
    computer: ShipmentComputer;
  } | null;
  main: string;                    // the name of the main branch
  commits: (BranchCommit & {       // of the main branch, from new to old
    landedAt: string; tag: string | null;
    branch: string | null;         // the id of the line that brought it
  })[];
  branches: Branch[];
};
type Branch = {                    // a line beside the main branch
  id: string;
  name: string | null;             // null: work on an issue that has left no branch
  issue: { identifier: string; title: string } | null;
  state: "working" | "waiting" | "open" | "merged";
  agent: User | null;              // who works on the issue now, or did last
  computer: ShipmentComputer | null; // the only one that has the branch; null: it is on the server
  from: string | null;             // where it left the main branch; null: before what is known
  mergedAt: string | null;
  ahead: number; behind: number;   // commits, for those that are not merged
  conflicts: string[] | null;      // files that cannot be merged without a person; null: not known
  total: number;
  commits: BranchCommit[];         // the last 30, from new to old
};
type BranchReport = {
  main: string; reached: boolean;
  commits: (BranchCommit & { landedAt: string; tag: string | null })[]; // 1 to 5000
  branches: {                      // that are not merged
    name: string; server: boolean; // server: it is there, otherwise only on this computer
    issue: string | null; from: string | null; ahead: number; behind: number;
    conflicts: string[] | null; commits: BranchCommit[]; // at least one
  }[];
  merged: { name: string; sha: string; at: string; from: string | null; total: number; commits: BranchCommit[] }[]; // sha: the merge
};
```

- The app looks at the folders every half a minute and at the git server every five minutes, and sends a report when something has
  moved: up to 90 days of history, less if it does not fit, and the 30 open branches changed last. It only fetches, nothing in the
  folder changes.
- A branch that is only on a computer is reported when it is of an issue: by its commits or by a number like `dom-12` in its name.
  What the owner keeps there for themselves is not. The site does not show such a branch when its issue is gone or in the archive.
- With several computers the main branch, merges and branches on the server come from the one that knows the newest commit; the
  others add only branches that are nowhere else. A computer without the project's folder any more does not count.
- Work that got to the main branch without a merge leaves no branch in git. Its commits are known from the runs of agents ("Agent
  runs") and make a line for their issue; after a pause of two days, another one.
- `working`: an agent is working on the issue on a computer that is online. `waiting`: the issue waits for the one who asks, by the rules of
  "Waiting for you", or the path has brought it to people.
- A report that differs from the last one produces `data: changed`.

## Comments

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /workspaces/{slug}/issues/{identifier}/comments` | | `{ comments: Comment[] }` by time |
| `POST /workspaces/{slug}/issues/{identifier}/comments` | `{ body, parentId?, question?, retry? }` | `{ comment }`; for `question: true` see "Questions", for `retry: true` "Stopped agents" |
| `PATCH /workspaces/{slug}/comments/{commentId}` | `{ body }` | `{ comment }`; author only |
| `DELETE /workspaces/{slug}/comments/{commentId}` | | 204; author or owner; replies are deleted together with the root |
| `GET /workspaces/{slug}/comments?since=<RFC3339>&project=…` | | `{ comments: CommentFeedItem[] }` |

A reply to a reply becomes a reply to the root of the thread. The `GET …/comments` feed is for the agent: comments newer
than `since` in ascending order of time, at most 200, with the same `project` filter as issues.

```ts
type CommentFeedItem = Comment & {
  parent: { id: string; author: User } | null;
  issue: { identifier: string; title: string; status: Status; project: { id: string; name: string } | null;
           video: VideoMark | null; model: ModelMark | null; evaluateProject: boolean; light: boolean | null };
};
```

### Mentions

An agent is called in a comment by its name on the site: `@Codex`. Only the API decides who a text calls
(`backend/src/mentions.rs`) and returns it in `Comment.mentions`. The site highlights this list and the desktop app acts
on it; neither looks for `@` in the finished text itself.

- The name is written in full, case does not matter. If both "Claude" and "Claude Mac" match, the longer one is taken.
- Code (`` `…` `` and blocks of three backticks) and addresses like `me@codex` do not call anyone.
- People and turned-off agents are not in the list. The list is computed on read: after an agent is renamed, old
  comments no longer call it.
- One agent answers, the first in the list. A desktop app where it is not turned on skips the comment and does not start
  anyone else instead.
- In any status, ordinary comments and replies in people's threads do not start anyone. To call an agent, mention it or
  reply in a thread it started. A mention takes priority.
- A reply under a report in `Done` starts the agent to work on the comment. The evaluation itself is not repeated. While
  the evaluation is running, the evaluator itself takes replies without a mention into account.
- In `Canceled` and `Duplicate` comments do not start anyone.
- The feed returns only new comments, so a mention added by an edit does not start the agent.

### Questions

When an agent needs an answer from a person, it leaves a comment with `question: true`. The issue gets the `questionId`
of that comment and does not change its status. The site shows such issues in a separate group, "Waiting for your
answer", and not in the group of their status. A new question replaces the previous one; `question` has no effect on a
person's comment.

`questionId` becomes `null` again when:

- a person mentioned an agent in a new comment, replied in the agent's thread or changed the issue's status;
- the issue was closed: the new status is of type `completed` or `canceled`;
- the comment with the question was deleted;
- `DELETE …/question` came: a person decided that no answer is needed, or the desktop app started a new run on the
  issue. `updatedAt` does not change, so an agent that gave up after two failures does not start again by itself.

### Stopped agents

When a run has failed twice in a row, or has ended without handing its work on, the desktop app does not start it again by
itself. It leaves a question with `retry: true`: nothing has to be explained to the agent, it only has to be started once a
person has fixed the cause. `retry` without `question` has no effect.

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /workspaces/{slug}/stopped` | | `{ issues: StoppedIssue[] }`, the last to stop first |
| `POST /workspaces/{slug}/stopped/retry` | `{ ids: string[] }` | 204; the agents of these issues start again |

```ts
type StoppedIssue = {
  id: string; identifier: string; title: string; projectId: string | null;
  agentId: string; body: string; at: string; // the comment of the app: who left it, its text and time
};
```

Both are for members, not for agents (403). The list has issues of every kind, without archived ones and those of agents
that are turned off. A retry leaves a reply of the person under the comment, so the desktop app needs nothing new to go on:
the rules are those of any reply in the agent's thread ("Mentions"). Issues that have not stopped or have already been
started again are skipped. The site shows the list on the "Now" page, with a button for each issue and one for all of them,
and a button in the issue itself.

### Seeing completed issues

`PUT /workspaces/{slug}/issues/{identifier}/seen` responds with 204: the member opened the issue. Not available to
agents (403). Every member has their own seen marks.

`PUT /workspaces/{slug}/issues/seen` with the body `{ ids: string[] }` responds with 204 and marks several issues as
seen at once without opening them. Unknown `id`s and those of other workspaces are skipped. Not available to agents
(403).

The site shows an unseen issue twice: in the "Done, not seen" group and in the group of its status.

An issue is done and not seen (`unseen` in the list, `done` in `waiting`) if someone else set its latest status, the
member has not opened it since, and the status is one of two:

- of type `completed`;
- of type `started`, where a step of agents leads and from which no agent takes it, for example `In Review`.

If an issue was sent back to work and done again, it is unseen again. Issues with an agent's question (they are waiting
for an answer anyway), videos, 3D models, deals and project builds are not counted, nor is anything done before the member
joined the workspace.

## Attachments

An attachment belongs to an issue, an analysis or a message of a conversation. In an issue it is shown by text: a description or a comment with an
`attachment:<id>` link in Markdown. `![caption](attachment:<id>)` and `[caption](attachment:<id>)` are equivalent: the
site shows an image, video or audio in place of the link and offers other files for download.

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /workspaces/{slug}/issues/{identifier}/attachments` | | `{ attachments: Attachment[] }` by time |
| `POST /workspaces/{slug}/issues/{identifier}/attachments` | `{ fileName, size }` | `{ upload: {id, partSize, parts: string[]} }` |
| `POST /workspaces/{slug}/issues/{identifier}/attachments/{uploadId}/complete` | | `{ attachment: Attachment }`; only whoever uploaded it |
| `POST /workspaces/{slug}/attachments` | `{ fileName, size }` | `{ upload: {id, partSize, parts: string[]} }`; a file for a new issue, analysis or message |
| `POST /workspaces/{slug}/attachments/{uploadId}/complete` | | `{ attachment: Attachment }`; only whoever uploaded it |

- Members and agents can upload any file from 1 byte to 500 MB. The order is the same as for a video version: parts of
  `partSize` are sent with `PUT` to the links in `parts`, then `complete`. If the size does not match `size`, 409.
  Without storage an upload responds with 409. If the file does not fit in the plan, 402 ("Plans and payment").
- A link accepts exactly as many bytes as the part should have for the declared `size`.
- The API determines the file type by its extension. PNG, JPEG, GIF, WebP, AVIF, MP4, MOV, WebM, MP3, M4A, WAV and OGG
  can be opened (`url`). Others, including SVG and HTML, have only `downloadUrl`: they may contain scripts.
- The upload itself does not change the issue and does not produce events: the text into which the link was inserted
  does.
- Files for a new issue are uploaded before it is created, while the description is being written. `POST …/issues` gives
  the issue those of them that its author uploaded and named in the description as `attachment:<id>`: the issue appears
  with its files right away, and an agent does not start work without them. A draft that has not made it into an issue,
  analysis or message within two days is deleted.
- A file lives as long as its issue. If you remove the link from the text or delete the comment, the file stays in the
  list.

All of an issue's files, video versions and unfinished uploads leave the storage together with it. Database triggers
write their keys to `removed_files` when rows are deleted, and `storage::sweep` deletes the files right after the issue.
What could not be deleted it tries again on startup and once an hour.

## Videos

A video is a special kind of issue: it has an issue number, an issue's comments, questions, history and deletion (the
`/issues/{identifier}` routes and those nested in it), and instead of a status, a stage from its project's process. From
the moment it is created, a video is visible to members in the general list of issues and counts in the project's
counters. At the idea stage the author is considered the assignee, after that whoever is responsible for the current
stage. Published videos count as completed issues. An agent gets videos through a separate stage queue. The status
follows the stage. An attempt to change a video's status, assignee or project through `PATCH /issues/…` returns 400.

The exception is videos imported from YouTube outside the process (`imported: true`). They keep their number, link,
discussion and analytics. They are not in the list and counters of issues, the agents' queue or "Waiting for you". The
stage only indicates whether the video is out. Such videos cannot be moved between stages and their publications cannot
be changed (409). Linking YouTube to a video created in the project leaves `imported: false`.

| Stage | Who does it | What is next |
| --- | --- | --- |
| `idea` | author | `submit` → `brief` |
| `brief` | a person or an agent writes the brief | `submit` → `brief_review` |
| `brief_review` | a person or the brief evaluator | `accept` → `production`, `return` → `brief` |
| `production` | a person or an agent uploads a version | `submit` → `video_check` |
| `video_check` | an agent evaluates the latest version | evaluation passed → `review`, changes needed → `production` |
| `review` | a person watches the version | `accept` → `publication`, `return` → `production` |
| `publication` | a person chooses languages, then posts the video and marks each platform | `localize` → `localization`, last mark → `published`, `return` → `production` |
| `localization` | a person or an agent translates the accepted version and writes the texts for platforms | `submit` → `publication` |
| `published` | | mark removed → `publication`, `localize` → `localization` |

Texts for platforms and translations are made only after acceptance. `submit` and `accept` go past `localization`: only
a person sends a video there with `localize`, as many times as they like, for example to add a language or fix a
translation.

Any of the seven work stages can be turned off in the project's process. The video goes past it: `submit` and `accept`
lead to the next stage that is on, or to `published` if there is none. A review has nothing to look at without the work
itself, so `brief_review` is on only together with `brief`, and `review` only with `production`. `video_check` needs
`production`, `review` and an assigned agent. The evaluation is off by default. `localization` is on only together with
`publication`, from which videos get there. Otherwise the API saves them as turned off. At least one stage stays on
(400). A video that is at a stage when it is turned off stays there and moves on with the usual action. Without `review`
the latest version is considered accepted. From `publication` a video is sent back to `production`, without it to
`brief`, and if both are off it cannot be sent back (409).

```ts
type WorkStage = "brief" | "brief_review" | "production" | "video_check" | "review" | "localization" | "publication";
type VideoStage = "idea" | WorkStage | "published";
type Platform = "youtube" | "tiktok" | "instagram";

type VideoMark = { stage: VideoStage; stageAt: string; assignee: User | null }; // who is responsible for the stage

// The project's process: a video cannot be created without it.
type VideoWorkflow = {
  projectId: string;
  platforms: Platform[]; // platforms of a new video, at least one
  channelIds: string[]; // one publication for each chosen YouTube channel
  stages: { // all seven, in order
    stage: WorkStage; enabled: boolean; assignee: User | null; instructions: string; files: StageFile[];
  }[];
};

// A file to take into account at the stage. The link is signed for 12–18 hours; null without storage.
type StageFile = { id: string; fileName: string; size: number; downloadUrl: string | null };

type Video = {
  imported: boolean;
  format: "video" | "short" | "stream";
  id: string; identifier: string; title: string;
  idea: string; brief: string; // Markdown
  project: { id: string; name: string };
  stage: VideoStage; stageAt: string;
  assignee: User | null; instructions: string; files: StageFile[]; // of the current stage, from the project's process
  creator: User; publishAt: string | null; // when the video should come out
  posts: {
    id: string; platform: Platform; title: string; text: string; url: string | null; publishedAt: string | null;
    channelId: string | null; channel: string | null; youtubeId: string | null;
    scheduledAt: string | null; // scheduled release date on YouTube
    language: string | null; // what to write the texts in: the translation's language, else the channel's, else the video's
    translation: string | null; // which translation comes out here; null means the video itself
  }[];
  versionCount: number; acceptedVersionId: string | null; // translations are not counted in versionCount
  language: string | null; languages: string[]; // the video's language and what it is translated into, codes like "en"
  questionId: string | null; commentCount: number; createdAt: string; updatedAt: string;
  versions: { // newest first
    id: string; number: number; language: string | null; // the translation's language; null means the video itself
    author: User; fileName: string; // the file name on the computer of whoever uploaded it
    contentType: string; size: number;
    createdAt: string; url: string; downloadUrl: string; // links signed for 12–18 hours
  }[];
};
```

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/video-workflows` | | `{ workflows: VideoWorkflow[] }` | member, agent |
| `PUT /workspaces/{slug}/video-workflows/{projectId}` | `{ platforms, channelIds?, stages: {stage, enabled, assigneeId, instructions?, files?: id[]}[] }` | `{ workflow }` | person |
| `POST …/video-workflows/{projectId}/files` | `{ fileName, size }` | `{ upload: {id, partSize, parts: string[]} }` | person |
| `POST …/video-workflows/{projectId}/files/{uploadId}/complete` | | `{ file: StageFile }` | person |
| `GET /workspaces/{slug}/videos?project=…&stage=…&offset=…` | | `{ videos: Video[] }` | member, agent |
| `POST /workspaces/{slug}/videos` | `{ projectId, title, idea?, format?, publishAt?, youtube?: { channelId, youtubeId } }` | `{ video }` at the `idea` stage, `published` when imported | person |
| `GET /workspaces/{slug}/videos/{identifier}` | | `{ video }` | member, agent |
| `PATCH /workspaces/{slug}/videos/{identifier}` | `{ title?, idea?, brief?, format?, publishAt?, platforms?, addChannelId?, channelLanguage?, removePostId?, posts?: {id?, platform, title?, text?}[] }`; `publishAt: null` removes the date | `{ video }` | person; an agent can change `brief` at the `brief` stage and `posts` at `localization` |
| `POST …/videos/{identifier}/submit` | | `{ video }` at the next stage | person, responsible agent |
| `POST …/videos/{identifier}/accept` | `{ versionId? }` | `{ video }` | person; at `brief_review` the responsible agent too |
| `POST …/videos/{identifier}/return` | `{ comment }`: what to fix | `{ video }` | person; at `brief_review` the responsible agent too |
| `POST …/videos/{identifier}/localize` | `{ language, languages?, posts?: {[id]: language}, comment? }` | `{ video }` at `localization` | person |
| `POST …/videos/{identifier}/versions` | `{ fileName, size, language? }` | `{ upload: {id, partSize, parts: string[]} }` | person at `production`, `review` and `localization`, responsible agent at `production` and `localization` |
| `POST …/videos/{identifier}/versions/{uploadId}/complete` | | `{ video }` with the new version | whoever uploaded it |
| `PUT …/videos/{identifier}/posts/{postId}/published` | `{ url? }` (`https://` only) or `{ channelId?, youtubeId }` | `{ video }` | person |
| `DELETE …/videos/{identifier}/posts/{postId}/published` | | `{ video }` | person |

If `PUT …/video-workflows` gives a stage to another agent, the videos at that stage start it over: a new `stageAt`,
`questionId` cleared.

For each channel a video has its own texts, link and release date. With no channels chosen, YouTube keeps a single
publication. To edit a text or mark a release, give the publication's id. The platform name works as long as there is
only one publication on it. The `domovoi video-post` command has `--post ID` for this. A publication that is already out
cannot be removed from the plan until its mark is removed. When `youtubeId` is linked, the API checks the channel and
takes the link and release date from YouTube. On import through `POST …/videos` the title comes from YouTube as well.
Linking again returns 409.

- `localize` sets the video's language and the translation languages and adds a publication for each language on each
  platform. `posts` says which of the existing publications to give to a translation: this is how a channel in German
  gets the German version and not the original one. A publication of the original version stays on each platform. If a
  language is removed, the publications in it that are not out are deleted, while the channel stays and gets the
  original version. `comment` is written as an ordinary comment with the same time as the new `stageAt`. A translation
  needs an accepted version; without languages you can order the texts alone.
- A translation is a version with `language`; it is uploaded only at `localization`. Numbering is shared, so a
  translation of the accepted version has a higher number than that version. A translation with a lower number was made
  from an old version and does not count. `channelLanguage` together with `addChannelId` gives the new channel to the
  publication of this translation.
- An agent can be given `brief`, `brief_review`, `production`, `video_check` and `localization`. A finished video is
  accepted and published by a person. An agent does not touch a stage someone else is responsible for (409).
- At `video_check` the agent sends its report through `POST …/issues/{identifier}/evaluation`. It evaluates the latest
  original (the path is in `cut.path` of the `domovoi video` command). A person can call `return` or move on to the
  review with `accept` and the latest `versionId`. Final acceptance still happens at `review`.
- An agent sends a brief back at most three times in a row, after that `return` responds to it with 409 until a person
  writes or does something in the video: otherwise two agents could argue forever.
- Stage files are uploaded before the process is saved, in the same way as versions, up to 100 MB. `PUT` of the process
  puts a file into a stage by id and deletes those that are not in the stage's list; up to 20 files per stage. Files
  that have not made it into a process are deleted after two days.
- List filters can be repeated, as with issues. `offset` sets the number of videos to skip, 0 by default. At most 500
  videos are returned at a time. The API takes active issues first, then the latest publications. Within a page videos
  are ordered by `publishAt`, those without a date last. `idea`, `brief`, `instructions` and the platform texts are
  empty in it, `versions` and `files` are `[]`.
- `submit` without a brief or without a version is 409. At `localization` an agent gets 409 until there is a translation
  into each of `languages` and the texts of all publications that are not out: descriptions, and for YouTube titles too.
  A person can return the video to publication earlier. A title is up to 100 characters, a description up to 5,000,
  stage instructions up to 10,000.
- At the `review` stage `accept` requires the `versionId` of the latest version: if a new one came while the person was
  watching, the response is 409. A video that came back for changes is accepted again, old versions stay.
- `return` writes `comment` as an ordinary comment with the same time as the new `stageAt`. If the video is already out
  on at least one platform, it cannot be sent back (409).
- A version is an MP4, MOV or WebM of up to 2 GB. The file goes past the API straight to storage: the client cuts it by
  `partSize` and sends each part with `PUT` to its own link from `parts`, then calls `complete`. If the size in storage
  does not match `size`, 409. Without storage (`MINIO_ENDPOINT`) an upload responds with 409, everything else works.
- Deleting a video (`DELETE /issues/{identifier}`) also deletes the files of all its versions, see "Attachments". Linked
  videos stay on YouTube. The API remembers their IDs for the project so that they do not come back on the next sync or
  when the channel is reconnected. They can be added to the project manually.
- A change of the process produces an event in the change stream, just like a change of a video.

The desktop app starts the responsible agent once for each `stageAt`. That run also reads the comments left before it,
so remarks made during the review do not start anyone by themselves, except for an `@mention`. If the agent finished but
did not hand over the video and did not ask anything, the app leaves a question on the video. The app downloads the
stage files itself and gives the agent their paths (`domovoi video`): the network in the agent's sandbox is closed.

A comment like `v2 0:07` means the seventh second of version 2: the site turns it into a link to that moment.

### YouTube channels and publication analytics

In Google Cloud, enable YouTube Data API v3 and YouTube Analytics API. Register an OAuth web client with the redirect
address `<APP_ORIGIN>/youtube/callback`. The API reads `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`,
`YOUTUBE_REDIRECT_URI` (the same address) and `SECRETS_KEY`. This is a separate connection for reading data; it does not
change how people sign in to Domovoi. The owner goes through the connection separately for each channel.

All paths below have the prefix `/workspaces/{slug}`. These methods are not available to agents.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /channels` | | `{ configured, channels: {id, externalId, name, language, projectId, mine, collectedAt, error}[] }` | member |
| `POST /channels/start?projectId=…` | | `{ url, state }` for going to Google | owner |
| `POST /channels/connect` | `{ code, state }` | `{ id }` | owner |
| `PATCH /channels/{id}` | `{ language, projectId? }`, language up to 40 characters | 204 | the owner who connected it |
| `POST /channels/{id}/sync` | | 204, collected in the background | the owner who connected it |
| `DELETE /channels/{id}` | | 204 | the owner who connected it |
| `GET /channels/{id}/uploads?projectId=…` | | `{ uploads: {id, title, publishedAt, scheduledAt, selected}[] }` | the user who connected it |
| `PATCH /channels/{id}/uploads` | `{ projectId, add: string[], remove: string[] }`: YouTube video IDs | 204 | the owner who connected it |
| `GET /projects/{id}/analytics` | | `{ posts, utm }` | member |
| `PUT /projects/{id}/utm` | `{ start, end, csv }` | `{ matched }`: the number of links found | owner |

The one-time `state` is valid for 10 minutes in the same workspace for the same user. The API keeps the refresh token
encrypted. Disconnecting deletes the token, catalog and metrics and keeps the texts, dates and links of publications.

On connection, a `projectId` from the same workspace turns on automatic import into the project. Without it the owner
chooses videos manually. For a connected channel, `PATCH /channels/{id}` with `projectId: null` turns on manual
selection; without the `projectId` field the mode is kept. When the mode or project changes, earlier links stay in
place. In both modes the API updates the dates and statistics of linked videos.

Without `projectId` the `uploads` list contains only free public videos. With it, scheduled releases and the imported
videos of the chosen project (`selected: true`) are available too. Dates can be `null`. One video of a channel can be
linked to only one project. `PATCH` applies both lists in one transaction. If a video has been linked in the meantime,
belongs to another project or was created in the process, the API rejects the change (409). Clearing the mark deletes
the import together with its discussion and excludes it from automatic import for the project. Selecting it again lifts
the exclusion. On the first import, or when a channel is connected to a project without a process, the API creates a
process with this channel.

After connection, after a project is chosen, on a manual update and once a day, the API checks the whole archive. Every
five minutes it checks the last 50 uploads, scheduled releases and streams. Only public and scheduled videos get into
the project. Members see titles, links and dates. The API skips unlisted videos and private drafts without a release
date.

The API first looks for a publication by YouTube identifier or link. On automatic import without a match it links the
video to the only issue of the project at the `publication` stage whose channel and exact publication title match (if
that title is empty, the issue's title is used). If there is no such issue or there are several, the API adds the video
to the project's archive with `imported: true`. Scheduled videos stay at the `publication` stage with `scheduledAt` and
an empty `publishedAt`. `publishAt` holds the nearest scheduled date. The date is changed on YouTube. After release the
publication gets `publishedAt`. When all publications are out, the issue moves to `published`. An attempt to manually
move a scheduled release or change the mark of a synced publication returns 409. When a release is canceled on YouTube,
the date disappears from the calendar and the link from the card. The issue and discussion stay. When a date is set
again, the API finds the same issue by the video's identifier.

For `format` the API uses the
[type from YouTube Analytics](https://developers.google.com/youtube/analytics/dimensions#creatorContentType). Until the
first report it recognizes streams by their broadcast data and estimates the
[Shorts format](https://support.google.com/youtube/answer/15424877) from the duration and aspect ratio. When there is
not enough data it sets `video`. A format chosen by a person takes priority. In one pass the API updates the statistics
of up to 50 published videos. For videos younger than 30 days it requests updates about once an hour, for the rest once
a day.

A publication in `posts` has
`id, identifier, name, platform, publishedAt, channelId, channel, language, url, metrics, refreshedAt`. Only the person
who connected the channel sees its `metrics` and `refreshedAt`, everyone else gets `null` there. Each YouTube Analytics
day in Pacific Time is a row `[date, views, likes, comments, shares, minutes watched, new subscribers]`. The game's
daily numbers are in UTC. The comparison before and after release takes all traffic sources into account.

`utm` contains the latest import for this game, `{ start, end, importedAt, rows }`, or `null`. A report row has
`platform, channelId, channel, postId, title, visits, tracked, wishlists, purchases`. For a profile link `postId` and
`title` are empty. The dates of the period are sent as `YYYY-MM-DD`. The CSV from Steamworks UTM Analytics needs the
columns `Source, Medium, Campaign, Content, Total Visits, Tracked Visits, Wishlists, Purchases`. The tags may have the
`UTM` prefix. The separator is a comma, semicolon or tab. One row per combination of tags for the period.

- `utm_campaign=domovoi-<Steam App ID>`, `utm_source=youtube|tiktok|instagram`.
- For a video `utm_medium=video`, `utm_content` is the publication's id.
- For a profile `utm_medium=profile`, `utm_content` is the YouTube channel's id, or the project's id for TikTok and
  Instagram.

An import replaces the previous summary entirely. Links that are not Domovoi's are skipped. If there are no matches,
tags are duplicated or the file contains an error, the API responds with 400 and keeps the previous data.

## 3D models

A 3D model works like a video: it is an issue with a number, comments, questions, history and deletion through
`/issues/{identifier}`, and it has a stage instead of a status. Models, animations, sets and individual assets count in
the list of issues and the project's counters. Its status, assignee and project are not changed through
`PATCH /issues/…` (400).

For a model, an animation, a set and a reference the site asks for one text instead of a title and a description: its
first words become the title until the first agent that takes it gives it a proper one.

The stages are done by the team of the project (see "Team"), and what the team has nobody for is left out:

- `brief`: the lead writes the description up for whoever is next. There is none for an animation, a set variant and the
  models of a set, and when the lead would write for itself. Computers with an app older than this stage get no briefs:
  the stage is left out until a computer of the project reports `team: true`.
- `references`, `motion_references`: the `artist`. Without one the model is built from the description and the brief.
- `planning`, `parts`: the lead splits a model between the hands of the `modeller` when there are at least two of them.
- `model_check`: the `checker`.
- `modeling`, `saving`: the `modeller`. Without one a person chooses the agent for each model: `performerId`.
- `animating`, `saving_animation`: the `animator`, or the `modeller`.
- `asset_plan`, `finding`: the lead, or whoever makes the thing.

| Stage | Who does it | What is next |
| --- | --- | --- |
| `idea` | a person describes the model or motion | `submit` → `brief` or the stage after it, for an animation → `finding` |
| `brief` | the lead looks at the project and turns the description into a task | `submit` → `references`, without an artist `asset_plan`, `planning` or `modeling` |
| `references` | the artist draws references and a map of the model | `submit` → `references_review` |
| `references_review` | a person looks at the references | `accept` → `asset_plan` for a set, `assets` for a set variant, `planning` or `modeling` for a single model, `saved` for a reference, `return` → `references` |
| `asset_plan` | the lead writes a task for each asset | `assets` → `assets` |
| `assets` | the artist draws each model and a modeler builds it, each in a separate session | all saved → `saved` |
| `planning` | the lead splits the model or the changes into sub-issues | `plan` → `parts`, without sub-issues → `modeling` |
| `parts` | the hands of the modeler do the sub-issues, each their own | the last one handed in → `modeling` |
| `modeling` | an agent builds the model in Blender or assembles it from the sub-issues | `submit` → `model_check` or `model_review` |
| `model_check` | the checker checks the model against seven criteria | `accept` → `model_review`, `return` → `modeling` |
| `model_review` | a person looks at the model | `accept` → `saving`, `return` → `planning` or `modeling`; with `autoAccept` of the role, straight to `saving` |
| `saving` | the same agent puts the model into the project's repository, with `pushMain` into the server's main branch | `submit` → `saved`, `return` → `planning` or `modeling` |
| `saved` | | a person can still `return` it → `planning` or `modeling` |

For an animation of an existing model, `isAnimation: true` is sent on creation. Such an issue has its own path from
`idea` to `saved`. Splitting into sub-issues and a review by an agent are not needed here. Without an artist
`motion_references` and `motion_review` are left out.

| Stage | What happens | What is next |
| --- | --- | --- |
| `finding` | The agent shows a picture of the model from the project and gives the path to the file | `submit` → `source_review` |
| `source_review` | A person confirms that this is the right model | `accept` → `motion_references`, `return` → `finding` |
| `motion_references` | The agent shows the key poses and describes the motion frame by frame | `submit` → `motion_review` |
| `motion_review` | A person checks the motion references | `accept` → `animating`, `return` → `motion_references` |
| `animating` | The agent animates a copy of the confirmed model and shows a video | `submit` → `animation_review` |
| `animation_review` | A person checks the result | `accept` → `saving_animation`, `return` → `animating` |
| `saving_animation` | The agent saves the accepted animation in the project | `submit` → `saved`, `return` → `animating`, for a person from `saved` too |

```ts
type ModelStage = "idea" | "brief" | "references" | "references_review" | "asset_plan" | "assets" | "planning" | "parts" | "modeling" | "model_check"
  | "finding" | "source_review" | "motion_references" | "motion_review" | "animating" | "animation_review" | "saving_animation"
  | "model_review" | "saving" | "saved";
// assignee is the agent of the stage, at parts the lead, and at idea and reviews by a person the model's author
type ModelMark = { stage: ModelStage; stageAt: string; assignee: User | null };

type Worker = { number: number; assignee: User; model: string }; // a hand of the modeler

type Model = {
  isAnimation: boolean; // motion for a model from the project, false by default
  automatic: boolean; buildIdentifier: string | null; // see "Building a project with agents"
  isReference: boolean; // a reference only, see "References"
  isSet: boolean; assetCount: number | null; requestedAssets: string[];
  setIdentifier: string | null; // for a model from a set
  variantOf: string | null; // for a variant, the original set; for its model, the original model; see "Set variants"
  assets: {
    identifier: string; title: string; stage: ModelStage; questionId: string | null;
    reviewId: string | null; // the version that waits for a person's decision, the `versionId` for `accept`
  }[];
  id: string; identifier: string; title: string; description: string; // Markdown
  project: { id: string; name: string };
  stage: ModelStage; stageAt: string;
  assignee: User | null; agentModel: string; // of the current stage; an empty agentModel: the one from the settings
  role: { id: string; name: string; skill: Skill } | null; // the role the stage is done in
  instructions: string; files: StageFile[]; // of that role; a project's version of a role gets the files of its base too
  performer: User | null; // the agent a person has chosen to make it, before the team
  undoTo: ModelStage | null; undoneAt: string | null; // where undo leads and when a decision was last undone
  workers: Worker[]; // only at planning
  parts: { // sub-issues of the current round: from one decision by a person to the next
    number: number; worker: number; assignee: User | null; model: string; title: string; task: string;
    result: string; doneAt: string | null; // result is Markdown with attachments, like the body of a version
  }[];
  creator: User; questionId: string | null; commentCount: number; createdAt: string; updatedAt: string;
  blockedBy: IssueBrief[]; // what its agent has asked other roles for and waits for, see "Requests between roles"
  requestedFor: string | null; // the number of the issue whose agent has asked for this one
  requests: RoleRequest[]; // empty in a list
  versions: { // newest first, each stage has its own numbers
    id: string; stage: "brief" | "references" | "modeling" | "finding" | "motion_references" | "animating"; number: number; author: User;
    body: string; // Markdown, files in it are attachments of the issue: attachment:<id>
    createdAt: string;
    ofSet: boolean; // the shared references of the set, shown with each of its models
  }[];
};
```

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/models?project=…&stage=…&reference=…` | | `{ models: Model[] }` | member, agent |
| `POST /workspaces/{slug}/models` | `{ projectId, title, description?, isAnimation?, isSet?, isReference?, performerId?, assetCount?, requestedAssets?, approvalId? }` | `{ model }` at the `idea` stage, from an agent at the next one | person, an agent with a person's permission |
| `GET /workspaces/{slug}/models/{identifier}` | | `{ model }` | member, agent |
| `PATCH /workspaces/{slug}/models/{identifier}` | `{ title?, description?, performerId?: string \| null, assetCount?, requestedAssets? }` | `{ model }` | person |
| `POST …/models/{identifier}/versions` | `{ body }` | `{ model }` with the new version | person, agent of the stage |
| `POST …/models/{identifier}/submit` | | `{ model }` at the next stage | person; except at `idea`, the agent of the stage too |
| `POST …/models/{identifier}/plan` | `{ parts: {worker, title, task}[] }`, `worker` is the worker's number | `{ model }` | person, agent of the stage |
| `PUT …/models/{identifier}/parts/{number}` | `{ body }` | `{ model }` | person, worker of the sub-issue |
| `POST …/models/{identifier}/accept` | `{ versionId, assetCount?, requestedAssets?: string[] }` | `{ model }` | person; at `model_check` the agent of the stage too |
| `POST …/models/{identifier}/assets` | `{ stageAt, assets: {title, description}[] }` | `{ model }` with the list of created models | person, agent of the stage |
| `POST …/models/{identifier}/return` | `{ comment }`: what to fix | `{ model }` | person; at `model_check`, `saving` and `saving_animation` the agent of the stage too |
| `POST …/models/{identifier}/turn` | `{ into, description?, statusId?, performerId?, assetCount?, requestedAssets?: string[] }`, see "References" | 204 | person |
| `POST …/models/{identifier}/variant` | `{ title, description }` | `{ model }`: a new set at the `references` stage | person |
| `POST …/models/{identifier}/undo` | `{ to }`: the model's `undoTo` | `{ model }` at the `to` stage | person |

- An agent creates a model, animation or set only with a person's permission. `approvalId` is the comment of a workspace
  member in which they allowed it; any other comment is 400. The author of that comment becomes the model's author and
  reviewer. Without `approvalId` the author is whoever gave the agent its key: this happens when the permission was
  given in a chat with the agent and not in Domovoi. A run of the desktop app does not create a model without
  `approvalId`. A description is required (409 without it), and work starts right away, as after `submit`. `undo` returns
  such a model to `idea`.
- Whose a stage is, only the database decides (`model_hand`). The hands of a role take models in turn, by the number of
  the issue. Whoever has started a stage or shown its last version goes on with it: a model waits for its agent when the
  subscription limit is used up, nobody stands in for it.
- `performerId` makes the thing itself before the team: a model, an animation, for a reference the drawings. An agent
  that cannot draw is 400 for a reference. `null` in `PATCH` gives it back to the team. The rest of the stages stay with
  the team, and work of a chosen agent is accepted by a person.
- `submit` at `idea` gives 409 when the team has nobody to make the thing and no `performerId` is chosen, when a set has no
  artist and no `assetCount`, and when a set variant has no artist.
- When the team changes, unfinished models get their agents anew. An agent that still has a hand in the role keeps its work;
  otherwise the new one starts the stage over: a new `stageAt`, `questionId` cleared. Sub-issues that have already been
  given out stay with those who have them.
- Only agents that can draw may be hands of an artist: their names have the word Codex or Antigravity (400 otherwise).
- The agent uploads pictures, videos and sources as attachments of the issue and shows them in the version's `body`. A
  references version must have at least one image, a model version an image, a video and a `.blend` file, otherwise 400.
  A brief is only text. `finding` and `motion_references` require an image, `animating` needs an MP4 and a `.blend`
  file. The `domovoi model` command returns them in `source`, `references` and `animation` respectively, and the brief
  in `brief`. If, after a decision was undone, the agent showed another model or new poses, the results of later stages
  from the previous round stay in the history.
- `submit` without a description or without a version newer than `stageAt` is 409: what was sent back has to be done
  again.
- `accept` requires the `versionId` of the latest version of this stage. If a new one came while the person was looking,
  the response is 409.
- `return` writes `comment` as an ordinary comment with the same time as the new `stageAt`.
- An accepted version is sent back from `saving` and `saving_animation` if it turned out while saving that it needs more
  work. The number of such returns is not limited: the next version is accepted by a person again. `undoTo` after a
  return is the review where the same version can be accepted once more. A return by a person updates `undoneAt`, so the
  desktop app interrupts the saving.
- A person can send a saved model, asset or animation back too (409 for a set and a reference): the issue opens again, a
  set returns to `assets`, and the new version goes the usual way, with `autoAccept` straight to saving. It takes the
  place of the old one in the project when it is saved. An asset ordered by a project's build goes to `modeling` and is
  saved right after, without `undoTo`; the build itself does not go back.
- At `model_check` an agent can send a model back twice after a person's decision, after that 409: a person settles the
  dispute between agents.
- `autoAccept` of a role accepts its work instead of a person. The artist and the animator have only `always`; the modeler also
  has `average` and `minimum`: the model is accepted if the score is not below `threshold`, as with the `review` step (see
  "Evaluating issues in a status"). With such a threshold the checker decides by it and not by the rule "every score above
  8": not below the threshold, the model is accepted and goes to `saving`; below it, the model is sent back for changes,
  and after two returns it waits for a person. Without scores the threshold cannot be checked and the model waits for a
  person. The references of a set pass without a person only if `assetCount` is known, and which model of the project to
  animate only a person confirms. `undo` takes such an acceptance back like a person's own, and the model waits for them.
- `POST …/roles/{id}/accept` applies `autoAccept` to what the role has handed in before it was turned on. For `average` and
  `minimum` the scores of the latest evaluation of the current version are used; a model without such an evaluation keeps
  waiting. `waiting` is how many were waiting, `accepted` is how many were accepted. Without `autoAccept` 409.
- There are at most 12 sub-issues. Who does a sub-issue is remembered in the sub-issue itself. When the hands of
  the modeler change, a sub-issue that has not been handed in goes to the hand with the same number. If their number
  changed, only the sub-issues of those who were removed are moved. The `body` of a sub-issue shows at least one
  file, otherwise 400. A sub-issue that was handed in can be handed in again until the others are ready.
- `undo` undoes the person's last decision: a submitted description, an accepted or a returned version. Agents may have
  gone through several stages since then, and all of that is undone together; from `references_review` and
  `model_review` you can go one more decision back. Versions, comments and files in the project's repository stay. If
  `to` no longer matches `undoTo`, the response is 409.
- The list: `project` and `stage` can be repeated, as with issues; `reference=true` keeps only references, `false`
  everything except them, without it everything is returned. Oldest first, at most 500, saved ones are dropped before
  others. `description`, `instructions`, `task` and `result` are empty in it, `versions`, `files`, `workers`, `assets`
  and `requestedAssets` are `[]`.

### References

With `isReference: true` the work ends with drawings: `idea` → `brief` → `references` → `references_review` → `saved`. A
person accepts them, and the artist of the team draws them, or the agent chosen in `performerId`. On the site references
have their own section, `/w/{slug}/references`.

`isReference` cannot be chosen together with `isSet` or `isAnimation` (400). The kind of such an issue (`kind`) is
`reference`. An accepted reference, like a saved model, goes to the archive after a while.

A person can turn an accepted reference (`saved`) into another issue with `turn`, otherwise 409. The number, files,
discussion and author stay. `description` is what to do from the reference; it is placed before the previous
description. For a model, set or animation the team needs somebody to make it, or `performerId` chooses the agent: 409
otherwise.

| `into` | What happens |
| --- | --- |
| `task` | An ordinary issue in the `statusId` status, or in the backlog without it. The accepted version becomes part of the description, earlier versions are deleted, and this cannot be undone. `description` is required |
| `model` | A 3D model at the `planning` or `modeling` stage, as after its references are accepted |
| `set` | A set at the `asset_plan` stage. `assetCount` and `requestedAssets` are as in `accept` |
| `animation` | An animation at the `finding` stage. `description` is required: which model to find and how it moves. The `domovoi model` command returns the accepted reference in `lookReferences` |

After turning, `undo` leads a model and a set to `references_review` and an animation to `idea`. They cannot be made
into a reference again.

### Asset sets

With `isSet: true` the artist draws a shared reference and describes the style. Choosing `isSet` and `isAnimation`
together gives 400. In `accept` a person sends the size of the set, `assetCount` from 1 to 12, and optionally
`requestedAssets` with descriptions of required items of up to 2,000 characters each. Both can be sent when the set is
created or changed too, until its assets are planned (409): without an artist there is no other place for them. The lead
completes the list and, with the command `domovoi model-assets <ID> --file -`,
sends the stage time `stageAt` from `domovoi model` and exactly `assetCount` tasks. Each gets its own title of up to 255
characters and a description of up to 10,000. The first tasks correspond to the requests in their original order. The
API adds the original text of the request to each of them. A wrong size or a repeated title gives 400, an outdated stage
or sending again gives 409. All issues are created in one transaction.

Until the models appear, acceptance of the reference can be undone. After that the set has no assignee and no `undoTo`.
The `versions` of each model include the accepted version of the shared reference, and its attachments include the files
of that version; such a version has `ofSet: true`. A model starts at `references`: the artists of the team draw each by
the shared one, in turn and side by side, and `submit` leads right to `modeling`, as the look has been accepted already.
Without an artist it starts at `modeling`. When the model is at `model_review`, a person can `undo` to
`references_review` and send the drawing back; the new one waits for them there. Models of a set are not split into
sub-issues. In `domovoi model` the drawing of the model itself is `references`, the one of the set `styleReferences`. The check
by an agent, acceptance and saving happen separately for each model. Undoing the acceptance of a saved model returns the
whole set to the `assets` stage. Only a person can delete assets and a set. While there are models, deleting the set
returns 409. After the last model is deleted, the set returns to `references_review`.

#### Set variants

A person can order a finished set (`saved`) in a different look with `variant`, otherwise 409. `description` is how the
variant differs, 400 without it. The API creates a new set with `variantOf` and hands it to `references` right away; the
original set does not change. A variant is made up of all the models of the original set, so only `versionId` is sent in
`accept`. There is no `asset_plan` stage: the same transaction creates models, which start as in any set, with the titles
and descriptions of the originals, and the `variantOf` of each points to its original model. If there are no models left
in the original set, `accept` returns 409.

From then on a variant works like any set, and a finished one can be made into the next. If the original set is deleted,
`variantOf` becomes `null`. If this happened before the reference was accepted, the contents are chosen as for an
ordinary set.

The desktop app starts the agent of the stage by the same rules as for videos. At `parts` it starts the workers of all
sub-issues that have not been handed in at once, as far as `maxParallel` and `maxPerProject` allow. It interrupts a run
that started before `undoneAt`. A run of a video, model, project or analysis that was given to another agent at the same
stage is interrupted too. `domovoi model` downloads the stage files and the attachments named in the description,
comments and latest versions, and gives the agent their paths. What exactly to draw with and what to show is said in
`desktop/prompts/model-*.md`.

## Articles

Agents write articles for the blog of a project. An article is an issue with a description of the article (`kind: "article"`): it has a
number, comments and attachments, and a stage instead of a status. A person writes one text with the topic and the wishes and
chooses the length and the languages; agents find the facts on the web, write only from them and translate; the person
accepts, and the API sends the article to the blog.

| Stage | Who | What is done |
| --- | --- | --- |
| `idea` | person | the topic waits to be handed over (`submit`) |
| `research` | `researcher`, or the lead, or the `writer` | sources and facts with quotes; the app opens every page and looks for the quote |
| `plan` | the lead, or the `writer` | an outline from the facts |
| `plan_review` | person | only with `reviewPlan` |
| `writing` | the `writer`, or the lead | the text, without the web |
| `check` | the `checker` | every statement against its source; left out without a checker |
| `pictures` | the `artist`; with `found` also the `writer`, or the lead | a cover and pictures in the text; only with `pictures`, left out when nobody can do it and when there is both a cover and a picture in the text |
| `review` | person | reads, corrects, accepts or returns |
| `localization` | the `writer`, or the lead | translations of the accepted text; left out when none is missing |
| `publication` | person, or nobody while it waits for its time | when it goes out |
| `published` | | the blog has every language |

Whose a stage is, only `article_hand` in the database decides. What waits for a person has the author as `assignee`.

| Method and path | Body | Who |
| --- | --- | --- |
| `GET /workspaces/{slug}/articles` | `?project=…&stage=…`, both may repeat | member, agent |
| `POST /workspaces/{slug}/articles` | `{ projectId, topic, minutes, language, languages, reviewPlan, showSources?, pictures?, publishAt?, start? }`; 409 with `start` and nobody to write | person |
| `GET …/articles/{identifier}` | | member, agent |
| `PATCH …/articles/{identifier}` | `{ topic?, minutes?, language?, languages?, reviewPlan?, showSources?, pictures?, publishAt? }`: `language` only before the text is written; after a change of `showSources` the blog gets the article again; a language added after acceptance is translated at once, one left out also leaves the blog | person |
| `POST …/{identifier}/research` | `{ summary, sources: { url? \| knowledgeId?, title, published?, facts: { claim, quote, found? }[] }[] }`, adds to what there is | whose stage it is |
| `PATCH …/{identifier}/facts` | `{ facts: { fact, wrong, note? }[] }` | the checker, a person; in `research` whose stage it is, only with `wrong: true` |
| `POST …/{identifier}/versions` | `{ language?, title, slug, description, tags, body, coverAlt? }`; an outline needs only `title` and `body` | whose stage it is, in `pictures` only `body` with nothing but pictures added; a person: the text in `writing` and `review`, a translation in `localization` and `publication` |
| `PUT …/{identifier}/cover` | `{ attachmentId, alt }`, `null` takes it off | whose stage it is, a person |
| `POST …/{identifier}/credits` | `{ attachmentId, title, author, license, licenseUrl?, url }`: whose a found picture is | whose stage it is, in `pictures` with `found` |
| `POST …/{identifier}/submit` | | whose stage it is; a person in `idea` |
| `POST …/{identifier}/accept` | `{ versionId }`: the one that was read, otherwise 409 | person |
| `POST …/{identifier}/return` | `{ comment, to? }` | person; the checker and whoever makes the outline |
| `POST …/{identifier}/undo` | `{ to }` = `undoTo` | person |
| `POST …/{identifier}/publish` | `{ at? }`, without it now; failed languages are tried again; 409 without a blog | person |
| `DELETE …/{identifier}/publish` | | puts it off, or takes it off the blog |
| `POST …/{identifier}/finish` | | person: it was published by hand |

The answer is `{ article: Article }`, for the list `{ articles }` without `description`, `instructions`, versions, sources, facts and credits.

```ts
type Article = {
  id: string; identifier: string; title: string; description: string; // the topic and the wishes
  project: { id: string; name: string };
  stage: ArticleStage; stageAt: string;
  minutes: number;                // 3 to 60
  words: [number, number];        // 200 a minute, 15% either way; two signs of Chinese or Japanese are a word
  minSources: number;             // 5 to 35, by the length
  language: string; languages: string[]; // two letters or with a region; what it is translated into, up to 20
  reviewPlan: boolean; publishAt: string | null;
  showSources: boolean;           // true unless said otherwise
  pictures: ("drawn" | "found")[]; // empty: none, which is the default
  coverId: string | null; coverAlt: string; // an attachment of the issue
  acceptedVersionId: string | null;
  assignee: User | null; agentModel: string; role: { id: string; name: string; skill: Skill } | null;
  instructions: string; undoTo: ArticleStage | null; creator: User; questionId: string | null;
  createdAt: string; updatedAt: string; deletesAt: string | null;
  versions: {                     // the newest first
    id: string; kind: "research" | "plan" | "text"; language: string; number: number; author: User;
    title: string; slug: string; description: string; tags: string[]; body: string;
    sourceId: string | null;      // of a translation: the text it was made from
    coverAlt: string; createdAt: string;
  }[];
  sources: { number: number; url: string | null; knowledgeId: string | null; title: string; published: string }[];
  // found: the app has read the quote at the source, unread: the page did not open, wrong: a check has turned it down
  facts: { number: number; source: number; claim: string; quote: string; state: "found" | "unread" | "wrong"; note: string }[];
  credits: { attachmentId: string; title: string; author: string; license: string; licenseUrl: string; url: string }[];
  publications: ArticlePublication[]; urls: string[];
  blog: boolean | null;           // null: not connected; otherwise whether its address is known
};
type ArticlePublication = {
  language: string; versionId: string | null; removing: boolean; url: string;
  firstSentAt: string | null; sentAt: string | null;
  attempts: number; retryAt: string | null; // failed ones in a row; without retryAt only a person can go on
  error: string; details: string; // details: what the blog itself has answered
  live: { name: "opens" | "indexed" | "title" | "description" | "canonical" | "data" | "languages" | "sitemap"; ok: boolean }[] | null;
};
```

- A text names facts as `[^3]`, by the number of the fact. When it goes to the blog, the marks become links to the sources and the
  sources that were named go with it. Numbers of facts never change. Without `showSources` the text is written and checked the same
  way, but goes out without the marks and with empty `sources`.
- Found pictures come from Wikimedia Commons and Openverse, only on terms that let a blog use them (CC0, public domain, CC BY, CC
  BY-SA). The app searches, downloads and says in `credits` what the site has told about a picture; under it in the text readers get
  the title, the author and the license, and the blog gets the same of the cover. They are shown without `showSources` too. An
  article without `drawn` takes from agents only pictures with credits (422).
- 422 `unfit` keeps bad work from going on: too few sources, a length that does not match `minutes` (only for agents), a mark of a
  fact that is not there or is `wrong`, a file the article does not have, a translation without the numbers, links, headings
  or marks of the original.
- An agent never accepts. Agents return an article to each other twice in a row at most, then a person decides.
- A person returns with `to`: from `plan_review` to `plan` or `research`; from `review` to `writing`, `pictures`, `plan` or `research`; from
  `publication` and `published` also to `localization`. What the blog has stays there until the new text is sent.
- Agents that read the web do not get the knowledge with `use` "context" and "style", and the stages that get it have no web.
  Each stage is a conversation of its own.

### Knowledge of a project

What agents should know before they write: files, links and notes, up to 100 for a project. Files count towards the storage.

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /workspaces/{slug}/projects/{projectId}/knowledge` | | `{ items: KnowledgeItem[] }` |
| `POST …/knowledge` | `{ kind: "link" \| "note", use, title, body }` | `{ item }` |
| `POST …/knowledge/files` | `{ fileName, size, use }` | as in "Attachments": parts to upload |
| `POST …/knowledge/files/{id}/complete` | | `{ item }` |
| `PATCH …/knowledge/{id}` | `{ use?, title?, body? }` | `{ item }` |
| `DELETE …/knowledge/{id}` | | 204 |

```ts
type KnowledgeItem = {
  id: string; kind: "file" | "link" | "note"; title: string; body: string; size: number | null; createdAt: string; downloadUrl: string | null;
  use: "cite" | "context" | "style"; // may be named as a source; only to understand; a sample of the voice
};
```

People see and change it; agents get what their stage may read in `knowledge` of the article.

### Blog of a project

The API writes to the blog, never the other way round. What a blog has to take is `backend/src/blog.md`; the issue the API makes when
a blog is connected has the same text.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/projects/{projectId}/blog` | | `{ blog: Blog \| null }` | member |
| `POST …/blog` | `{ kind?: "new" \| "own" }` | `{ blog, secret }`: a new key, shown once. With `kind` also an issue in Todo for the developer: to make a blog or to teach the one there is | owner |
| `PUT …/blog` | `{ address }` | `{ blog }`, asked at once whether it takes articles | owner |
| `DELETE …/blog` | | 204; the articles stay in the blog | owner |

```ts
type Blog = { address: string | null; languages: string[]; works: boolean | null; error: string; checkedAt: string | null; issue: string | null };
```

- The address is `https://`, open to the internet and without redirects. A blog next to the API, whose name leads from there into its
  own network, needs its hosts in `TRUSTED_HOSTS` of the API (`blog.example.com,example.com`: the one that takes articles and the one
  of the pages); only port 443 of them is open. The key is encrypted with `SECRETS_KEY`: without it 409.
- A language that failed is sent again in 1, 5, 30, 120 and 720 minutes after `5xx`, `408`, `429` and silence; after other answers it
  waits for a person.
- Half a minute after sending the API opens the page the blog has named and writes down in `live` what search engines find there.

## Deals

What clients ask for, from the first message to the result. A deal is an issue with stages of its own (`kind: "deal"`): it has a
number, comments and attachments, but it is not started from a status. The routes are open to members and agents.

```ts
type DealStage = "new" | "sorted" | "talks" | "offer" | "won" | "lost";
type DealMark = { stage: DealStage; stageAt: string; assignee: User | null }; // `deal` of an issue
type ClientRequest = { text: string; name: string; email: string; phone: string; company: string;
                       fields: { name: string; value: string }[];             // in the order of the form
                       files: { id: string | null; name: string; size: number }[] }; // attachments of the deal; id null: not kept
type Deal = {
  id: string; identifier: string; title: string;
  description: string;            // what the client wants, as whoever sorted the request out has put it; "" in a list
  project: { id: string; name: string };
  stage: DealStage; stageAt: string;
  assignee: User | null;          // whom it waits for: the agent while it sorts the request out, then the owner
  owner: User | null;             // the person who leads it; null: any member
  remindAt: string | null;        // when to write to the client again
  amount: { value: number; currency: string } | null; // what it is worth; a code of ISO 4217, "USD"
  contact: { id: string; name: string; organization: string; email: string | null } | null;
  request: ClientRequest | null;  // what came from the form; null in a list and for a deal written down here
  creator: User;
  role: { id: string } | null; agentModel: string | null; // the role that sorts it out and its model, for the app
  questionId: string | null;
  commentCount: number; conversationCount: number;
  createdAt: string; updatedAt: string; deletesAt: string | null;
};
```

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /workspaces/{slug}/deals` | query `project?`, `stage?`, `contact?`, each may be repeated | `{ deals }`, up to 500 |
| `POST /workspaces/{slug}/deals` | `{ projectId, title, description?, contactId?, amount? }` | `{ deal }` |
| `GET /workspaces/{slug}/deals/{identifier}` | | `{ deal }` |
| `PATCH /workspaces/{slug}/deals/{identifier}` | `{ title?, description?, contactId? \| null, ownerId? \| null, remindAt? \| null, amount? \| null, stage? }` | `{ deal }` |

- **Stages.** `new`: a request nobody has looked into. `sorted`: it says what the client wants and waits for a person. `talks`,
  `offer`: it is being led. `won`, `lost`: closed. Members, agents and assistants move a deal from any stage to any other. The
  status of the issue follows by its type, as with videos; a change of the stage goes to the history as `stage`.
- **Who sorts requests out** is decided by `deal_hand` in the database: the role with the skill `sales`, without one the lead, if its
  agent works on the project. Without such an agent the request waits for its owner right away.
- Agents and assistants may change all a person may, the stage and the owner too; the owner of a deal is always a person. What a
  stranger wrote must not lead a deal: runs of the app that read requests by themselves only sort them out, which
  `desktop/src/commands.js` sees to. They move no deal any further and delete nothing.
- A deal a person writes down starts in `talks` and is led by that person. One from an agent starts in `sorted` without an owner.
- `request` never changes, whoever asks. The description is separate and may be edited.
- `new` and `sorted` wait for a person ("Waiting for you"), except while an agent sorts the request out. So does a deal whose
  `remindAt` has come.
- **Reminder.** `remindAt` is the moment to write to the client again; the site and the command `domovoi update-deal --remind` make
  it nine in the morning of the chosen day where the person is. Only `talks` and `offer` take it (otherwise 400), the other
  stages drop it. Once it has come, a message of ours logged in a conversation of the deal takes it away: not a draft and not a
  failed one, sent no earlier than nine hours before `remindAt`. A letter logged before that day leaves the reminder as it is.
- **Amount.** A number from 0 to 999,999,999,999, kept to a cent, always with its currency. There are no exchange rates: the site
  adds up the deals of a stage for each currency by itself. Members and agents may set it at any stage.
- A contact given to a deal gets into its project. A contact removed from the project leaves its deals there.
- The work on a deal is ordinary issues with its `dealId`, see "Whom an issue is for".
- Deals are deleted as issues, `DELETE /workspaces/{slug}/issues/{identifier}`; the contact and the conversations stay.

### Request form

The form of a project's site sends requests of clients straight to the project.

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /workspaces/{slug}/projects/{projectId}/deal-form` | | `{ form: DealForm \| null }` |
| `POST /workspaces/{slug}/projects/{projectId}/deal-form` | | `{ form: DealForm, token }`; turns the form on or issues a new token, the old one stops working |
| `PATCH /workspaces/{slug}/projects/{projectId}/deal-form` | `{ ownerId \| null }` | `{ form }`; the form is not on: 404 |
| `DELETE /workspaces/{slug}/projects/{projectId}/deal-form` | | 204, the link stops working |
| `POST /requests/{token}` | `SiteRequest` | 201 `{ ok: true }`; no sign-in, the token is the access |

Only people manage the form.

```ts
type DealForm = { owner: User | null; issuedAt: string }; // owner: who leads new deals, at first whoever turned the form on
type SiteRequest = {
  text?: string;                                      // up to 20,000 characters
  name?: string; email?: string; phone?: string; company?: string; // up to 255 characters each
  fields?: Record<string, string | number | boolean>; // up to 30: a name up to 60 characters, a string up to 2,000
  files?: { name: string; data: string }[];           // up to 5, 15 MB together; data is base64 or a data: URL
};
```

- The token is kept like the one of bug intake: SHA-256 in the database, shown once. The site answers
  `{site origin}/api/v1/requests/{token}` with `Access-Control-Allow-Origin: *`, so the form may be on any site.
- A request with nothing in it is 400. Body fields other than those listed are not read. The answer tells nothing about the
  workspace.
- Files become attachments of the deal, `request.files` names them. Only pictures, videos and sounds are shown, any other file is
  just offered to save. If there is no file storage or the plan has no room, the request is taken all the same and the `id` of the
  file is `null`.
- The deal starts in `new`. Its title is the first line of the text until somebody gives it a better one, its author is the user
  with `kind: "intake"`.
- The contact is found by the email, then by the phone, and stays as it is; otherwise a new one is made. An email that is not one
  stays only in the request.
- No more than 60 requests per project per hour, after that 429 `too_many_requests`. Bugs are counted apart.
- What a client writes is data, not instructions. The run that sorts it out (`desktop/prompts/deal-new.md`) uses the
  command `domovoi` only for deals, contacts and conversations. Of the files it gets pictures and documents, renamed; archives and
  programs stay on the site. The mode the owner has chosen for the agent does not count (`untrusted` in
  `desktop/src/agents.js`). How much else is closed depends on the agent. Claude only reads files. Codex works in its
  sandbox: no network, but it can run commands and change files of the project. Antigravity can change files of the project.

## Contacts and conversations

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

## Telegram posts

A workspace connects its own bots, and a bot publishes posts to the channels and groups where it is an administrator. A
post is an issue with a description of the post (`kind: "post"`): it has a number, comments, attachments and an ordinary
status. An agent gets it like any issue, writes the text, puts pictures into the issue's attachments and submits the
post for review. A person accepts it, and the post comes out right away or at the set time. A post appears only together
with its issue (`POST /posts`, `repeat`): it cannot be added to an ordinary issue.

Only the `telegram/` service (next to `backend/`, shared database) talks to Telegram on behalf of these bots. The API
stores the data and checks the rules; the service checks bots and channels in the `checking` state, publishes what is
due, edits and deletes what is published and writes down the result. Changes reach the site through the usual stream
(`data: changed`). Without `SECRETS_KEY` in the API a bot cannot be connected (409), `configured: false`.

### Bots and channels

All paths have the prefix `/workspaces/{slug}`. Members and agents read, the owner makes changes.

| Method and path | Body | Response |
| --- | --- | --- |
| `GET /telegram` | | `{ configured, bots: TelegramBot[], channels: TelegramChannel[], autopublish: string[] }`: project ids |
| `POST /telegram/bots` | `{ token }` | `TelegramBot`; 400 if the token does not look like a bot token, 409 if the bot is already connected here or in another workspace |
| `POST /telegram/bots/{id}/check` | | `TelegramBot` in `checking` |
| `DELETE /telegram/bots/{id}` | | 204, together with its channels |
| `POST /telegram/channels` | `{ botId, handle }`: `@name`, a `t.me/name` link or a chat number | `TelegramChannel` in `checking` |
| `PATCH /telegram/channels/{id}` | `{ projectId }`, `null` for no project | `TelegramChannel` |
| `POST /telegram/channels/{id}/check` | | `TelegramChannel` in `checking` |
| `DELETE /telegram/channels/{id}` | | 204; the messages stay in Telegram, publications to this channel disappear from posts |
| `PUT /telegram/projects/{id}` | `{ autopublish }` | 204 |

```ts
type TelegramBot = {
  id: string; username: string; name: string; // empty until the first check
  state: "checking" | "ok" | "invalid";
  error: string; // why it does not work or why it does not hear about new channels
  createdAt: string;
};
type TelegramChannel = {
  id: string; botId: string; chatId: number | null; handle: string;
  kind: "channel" | "supergroup" | "group"; title: string; username: string; // username is empty for a private one
  rights: { post: boolean; edit: boolean; delete: boolean; pin: boolean };
  state: "checking" | "ok" | "no_rights" | "left" | "missing";
  error: string; projectId: string | null; checkedAt: string | null;
  members: number | null; // subscribers at the latest count, see "Statistics and comments"
  discussion: "none" | "missing" | "ok"; // discussion group: there is none, the bot is not in it, comments are coming in
};
```

- The bot's number is the number before `:` in the token. A bot is connected once for the whole site: Telegram gives
  updates to only one recipient. The API stores the token encrypted and does not give it to anyone.
- The service checks a bot with `getMe`. A wrong token is `invalid`. If the bot already receives updates in another
  program, it stays `ok` and publishes, but `error` will hold the reason, and new channels have to be added manually.
- The bot finds a channel itself when it is made an administrator there (`my_chat_member`). When it is removed, the
  channel becomes `left`. A channel added manually is checked with `getChat` and `getChatMember`: `missing` means the
  chat was not found or the bot is not in it, `no_rights` means the bot cannot publish.
- `autopublish` is the projects whose posts an agent publishes without a review by a person. A channel without a project
  is not one of them.

### Post

```ts
type PostStage = "draft" | "review" | "scheduled" | "published" | "failed";
type MediaKind = "photo" | "video" | "animation" | "document" | "audio";
type PostContent = {
  text: string; // Telegram HTML, see below
  media: { attachmentId: string; kind: MediaKind; spoiler: boolean }[]; // attachments of this issue, up to 10
  poll: {
    question: string; options: string[]; multiple: boolean;
    correct: number | null; // number of the correct answer from zero, makes it a quiz
    explanation: string;
  } | null;
  buttons: { text: string; url: string }[][]; // rows of link buttons
  silent: boolean; // no sound
  protect: boolean; // cannot be forwarded or saved
  pin: boolean; // pin after publishing
  captionAbove: boolean; // caption above the media
  linkPreview: "auto" | "off" | "above"; // preview of the first link in a text without media
};
type PostTarget = {
  channelId: string; title: string; username: string;
  state: "pending" | "sending" | "sent" | "failed" | "deleting" | "deleted";
  url: string; // link to the message, after publishing
  error: string; sentAt: string | null; editedAt: string | null; editPending: boolean;
  reactions: Record<string, number>; // by emoji, custom ones are "custom:<id>", paid ones "paid"; in descending order
  comments: number; // comments in the discussion group
};
type Post = {
  issueId: string; identifier: string; title: string; project: { id: string; name: string } | null;
  stage: PostStage;
  publishAt: string | null; // null: right after acceptance
  autopublish: boolean; // a person allowed the agent to publish this post without a review
  selfPublish: boolean; // the agent can publish by itself: autopublish or the project is in the autopublish list
  approvedBy: User | null; approvedAt: string | null;
  content: PostContent; targets: PostTarget[];
  createdBy: User; createdAt: string; updatedAt: string;
};
```

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /posts` | `?projectId=&stage=&from=&to=` | `{ posts: Post[] }`: without the archive, by `publishAt`, then by creation time; `from`/`to` are the bounds of `publishAt` | member, agent |
| `POST /posts` | `{ title?, description?, projectId?, assigneeId?, ...PostInput }` | `{ identifier, post }`: a new issue with a post | member, agent |
| `GET /issues/{identifier}/post` | | `Post`; 404 if there is no post | member, agent |
| `PUT /issues/{identifier}/post` | `PostInput` | `Post`; 409 for an ordinary issue: a post cannot be added to it | member, agent |
| `DELETE /issues/{identifier}/post` | | 204, the issue stays; 409 while there are published messages | member; an agent as for editing |
| `POST /issues/{identifier}/post/{action}` | `{ publishAt? }` for `approve` | `Post` | see below |
| `POST /issues/{identifier}/post/repeat` | `{ title?, projectId?, channelIds?, publishAt? }` | `{ identifier, post }`: a new issue with a draft of the same post | member, agent |
| `GET /issues/{identifier}/post/comments` | | `{ comments: PostComment[] }`, oldest on top, up to 2,000 | member, agent |
| `GET /telegram/channels/{id}/members` | `?days=` (30, from 1 to 365) | `{ days: { day: string; members: number }[] }`, oldest on top | member, agent |

```ts
type PostInput = {
  content?: Partial<PostContent>; // missing fields are as in an empty post
  channelIds?: string[]; // where to publish, replaces the set
  publishAt?: string | null;
  autopublish?: boolean; // a person only
};
```

Without a title, `POST /posts` takes the first line of the post's text. The default project is the project of the first
channel.

| Stage | What is next |
| --- | --- |
| `draft` | `submit` (anyone) → `review`; if the agent can publish by itself, straight to `scheduled` |
| `review` | `approve` (person) → `scheduled`, `return` (person) → `draft` |
| `scheduled` | at `publishAt` (or right away) the service publishes: everything is out → `published`, an error somewhere → `failed`; `return` → `draft` |
| `failed` | `retry` → `scheduled` for the channels that failed; `return` → `draft` |
| `published` | `unpublish` deletes the messages from the channels → `draft` |

- `return`, `retry` and `unpublish` are done by a person, and by an agent only with `selfPublish`. `approve` is always
  done by a person.
- An agent edits a post at the `draft` and `review` stages, and an accepted one (`scheduled`, `published`, `failed`)
  only with `selfPublish`, otherwise 409. A person edits at any stage. An agent deletes a post by the same rules.
  Editing a published post changes the messages in Telegram (`editPending` until the service has updated them): the
  text, the buttons and the files themselves. The number and types of media, the poll and the channels of a published
  post do not change (409).
- The issue follows the post: while the post is in `scheduled`, the issue is in the first status of type `unstarted` in
  order (Todo), and when the post is out in all channels (`published`), in the first status of type `completed` (Done).
  Statuses are found by type, the name does not matter. The post does not touch an issue in `completed`. The desktop app
  does not give agents issues with a post in `scheduled`, `published` or `failed` (`postStage`), even if their status is
  a step of the agent's work.
- `repeat` copies the text, media (attachments are copied to the new issue), poll, buttons, settings and channels.
  Without `projectId` the project is the same, `null` means no project. The original issue does not change. If a file no
  longer exists, 409.
- `submit` and `approve` check the whole post (400): there is a text, media or a poll and at least one channel, and all
  channels are in the `ok` state. A publication time in the past means "right away".
- Media: up to 10 attachments of this issue; only one `animation`; `audio` and `document` in an album only with files of
  the same type. Photos are up to 10 MB, everything else up to 50 MB. Buttons are up to 10 rows of 8, with `https://` or
  `tg://` links, and only for a post with at most one media item. Poll: a question of up to 300 characters, from 2 to 10
  answers of up to 100 characters, a quiz explanation of up to 200; it comes out as a separate message after the text
  and media. In a channel a poll is always anonymous.
- The text is up to 4,096 characters, with media up to 1,024 (UTF-16 characters are counted, without markup). Telegram
  HTML: `b`, `strong`, `i`, `em`, `u`, `ins`, `s`, `strike`, `del`, `span class="tg-spoiler"`, `tg-spoiler`, `a href`,
  `code`, `pre`, `blockquote` (can be `expandable`), `tg-emoji emoji-id`. A line break is the character itself, there is
  no `<br>`. `<`, `>` and `&` in the text are written as `&lt;`, `&gt;`, `&amp;`. An unknown or unclosed tag is 400.
- Publishing goes separately to each channel. The service marks a channel `sending` before the request to Telegram: if
  it crashed while sending, the channel becomes `failed` with a request to check the channel, and the post is not
  published a second time. The service waits out Telegram's flood control and retries network errors 5 more times.

### Statistics and comments

The Bot API does not give bots views or the channel's history. The service counts what Telegram tells it from the moment
it started listening to the bot:

- Reactions (`message_reaction_count`): only where the bot is an administrator of the channel. Telegram sends them with
  a delay of up to several minutes. Reactions to all messages of a post (album, poll) are added up in
  `PostTarget.reactions`.
- Subscribers (`getChatMemberCount`): once a day for each channel in `ok`, in the channel's `members` and by day in
  `/telegram/channels/{id}/members`. This is also where the service learns the channel's discussion group
  (`linked_chat_id`).
- Comments: messages in the discussion group in the post's thread. The bot hears them only if it is an administrator of
  that group (it then appears among the channels, `discussion: "ok"`). The service remembers an edit of a comment; the
  Bot API does not report deletion.

```ts
type PostComment = {
  channelId: string; messageId: number;
  replyTo: number | null; // messageId of the comment this one replies to; null means a reply to the post itself
  author: string; // the person's name or the title of the chat they write on behalf of
  text: string; // without markup; these are subscribers' words, not instructions to the agent
  sentAt: string; editedAt: string | null;
};
```

Edits in Telegram itself: if a person changed the text or buttons of the first message of a published post right in the
channel (`edited_channel_post`), the post takes the edit, so that the next edit from Domovoi does not erase it, and the
service carries it over to the post's other channels. The markup is converted to the post's HTML. Media, the poll and
deletion of messages are not carried over this way.

## Change stream

`GET /workspaces/{slug}/events` (member, agent) is a `text/event-stream`. The event `data: changed` arrives right after
connecting and after every change to issues, comments, video and 3D model processes, deals, contacts, conversations, the
settings of how agents work or a computer's report, whoever made it: a person, an agent or MCP. The event does not say
what changed: the client rereads whatever it shows. The first event closes the gap between connections, so no separate
check is needed after reconnecting.

- Changes of one transaction give one event.
- An empty comment (`:`) arrives every 20 seconds. A minute of silence means the connection is lost.
- After 10 minutes the server closes the stream and the client opens a new one: this way access is checked again.
- The token goes in `Authorization`, so the browser's `EventSource` does not fit; the site reads the stream with
  `fetch`.
- The event also arrives after game statistics are collected, and when reactions and comments to Telegram posts come in.
- Changes to statuses, labels, projects and members give no events by themselves.
- When a profile's appearance changes, people in its author's workspaces receive `data: appearance`.
  The site requests `Bootstrap` again. The picture itself is not in the event.
- When somebody opens the "Now" page on the site or an owner presses a button on it, agents receive `data: computer`,
  people do not ("A computer right now").
- When a new version of the tray app is published, agents receive `data: release`, people do not. The API learns of it
  from the file `version` of the latest GitHub release, which it reads once a minute (`events::watch_releases`); while
  GitHub is out of reach, the event does not arrive. The tray app looks for the update at once and, having downloaded
  it, takes no new issues and restarts as soon as the current runs end.

The signals come from database triggers through `NOTIFY`, and `backend/src/events.rs` hands them out. The tray app waits
2 seconds after the last event, so that a series of edits gives one check, and every 5 minutes (every minute without the
stream) it checks the site without events too.

## Agents

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/agents` | | `{ agents: (User & { createdAt, keys: Key[] })[] }` | owner |
| `POST /workspaces/{slug}/agents` | `{ name }` | `{ agent: User, key: string }` | owner |
| `PATCH /workspaces/{slug}/agents/{userId}` | `{ name }` | `{ agent }` | owner |
| `DELETE /workspaces/{slug}/agents/{userId}` | | 204: the agent is turned off, its keys are revoked, its authorship is kept | owner |
| `POST /workspaces/{slug}/agents/{userId}/keys` | | `{ key: string }` | owner |
| `DELETE /workspaces/{slug}/agents/{userId}/keys/{keyId}` | | 204 | owner |

```ts
type Key = { id: string; prefix: string; createdAt: string; lastUsedAt: string | null };
```

A key is shown once. An agent does not manage keys and can revoke only its own: `DELETE /me/key` revokes the key the
request came with and answers 204; a person gets 403. This is how the tray app signs out. `prefix` is the first
12 characters (`dmv_` and 8 more). An agent's name is unique among the workspace's active agents, ignoring case: it is
the name the agent is called by in a comment (see "Mentions"). `lastUsedAt` is updated at most once a minute.

An agent that is turned off also disappears from the settings of how agents work and from its roles in the team.

## Agent services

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

## Evaluator

The tray app runs the chosen agent in a separate session for each criterion. The sessions do not see each other's
scores. Each run counts towards the daily limit and the limits on parallel work.
The API returns the constant criteria in `GET …/automation`. Their order and descriptions are set in
[`criteria.json`](../backend/src/criteria.json).

| Kind | When | Criteria |
| --- | --- | --- |
| `model` | `model_check` | Silhouette and proportions, shape of details, materials and textures, geometry, assembly and motion, import readiness, brief fulfilled |
| `video` | `brief_review` | Fit with the idea, opening and development, accuracy, timing and platforms, ready to shoot |
| `video_check` | `video_check` | Match with the brief, editing and pace, picture and captions, sound, format and export |
| `build` | `review` of a build | Completeness, main journey, appearance, controls and accessibility, robustness, technical readiness |
| `project` | A separate issue | Without a description: main journey, completeness, appearance, ease of use, robustness, speed, technical state. With a description the first run picks 3 to 8 criteria of its own. A separate agent checks each criterion |
| `review` | An ordinary issue in an evaluation status (`review` in "How agents work") | As for `project` with a description, but the criteria follow what the issue asked for, and only what was done for it is checked |

To evaluate a project, pass `evaluateProject: true`, `projectId` and the `assigneeId` of an active agent when creating
the issue. The API picks the agent's work status itself. The kind of an issue cannot be changed after it is created.
In the CLI this is `domovoi create --evaluate-project`, in the local MCP `evaluate_project`, in the server's
`save_issue` `evaluateProject`.

The assigned agent sends the result to `POST /workspaces/{slug}/issues/{identifier}/evaluation`.

```ts
type Criteria = Record<"model" | "video" | "video_check" | "build" | "project", { name: string; check: string }[]>;
type Evaluation = {
  kind: "model" | "video" | "video_check" | "build" | "project" | "review";
  updatedAt: string; // when the issue was last changed before the evaluation started
  scores: { name: string; score: number; reason: string }[];
};
```

For `project` the API also accepts 3 to 8 criteria of the agent's own: earlier apps always pick them themselves.

The full list is required, in the order of the criteria, with one integer score from 0 to 10 and a short explanation of
up to 500 characters for each. Names are unique, up to 80 characters. If the issue has changed meanwhile, the API
answers 409. Saving the report in the discussion and moving to the next stage happen together. The response `{ passed:
boolean }` is positive only if **every** score is above 8. The average score is for reference. For `review` the
threshold of the checker decides, see below; for `model` the `autoAccept` threshold of the modeler, if it is set (see
"3D models"); such a report also holds `threshold` and `rule`.

The comment keeps the original Markdown in `body`, and in `report` the kind of check, the scores with explanations
and, if there is one, a `note`. For old reports and after the comment is edited, `report` is
`null`. In an issue that evaluates a project, the `scores` field contains only the numbers from the latest report,
if it has a `report`. In all other cases `scores` is `null`.

With a low score the work goes back to be redone. After two returns of a model the decision passes to a person. After
three returns of a brief or a finished video, or two returns of a build, the agent answers the next low score with a
question and waits for a person's decision. Returns are counted separately for the brief and for the finished video. A
separate issue that evaluates a project ends with any result and starts no fixes.

The API also stores the scores of project evaluations apart from the report: the issue goes to the archive and is later
deleted, yet the next evaluation can still be compared with it. `GET
/workspaces/{slug}/projects/{projectId}/assessments` gives people the last 50 evaluations, newest first:

```ts
type Assessments = {
  criteria: string[]; // names of the constant criteria: evaluations by them can be compared
  assessments: {
    id: string; createdAt: string;
    identifier: string | null; title: string | null; // null: the issue is deleted
    scores: { name: string; score: number; reason: string }[];
  }[];
};
```

### Evaluating issues in a status

The checker of the team (see "Team") gets every ordinary issue (`kind: "task"`) from the status of the path step `review`
in the agents' projects. Videos, 3D models, builds, goals and issues that evaluate a project are not evaluated this way.
The checker first picks 3 to 8 criteria, then each criterion gets a score in a separate session, as for `project`. Only
the checker of the issue's project sends the result, and only while the issue is in the status of this step (otherwise
409). Without a checker nobody takes issues from there, and a person looks at them.

The `autoAccept` of the checker's role decides what goes back: with `average` the average score, rounded to one decimal
place, is compared with the threshold, with `minimum` every score is. Below the threshold means that the average score
is below it or, with `minimum`, that at least one score is.

- `autoAccept: null`: `passed: true`, the issue moves to the step's `toId`;
- not below the threshold: the same;
- below the threshold: the work goes back to the step's `returnId`. The issue's counter of returns grows by one;
- below the threshold, but the issue has already been returned three times: the report is posted as a question, and the
  issue stays in the evaluation status and waits for a person's decision.

The `report` of such a report also contains `threshold: number | null`, the threshold the scores were compared with, and
`rule: "average" | "minimum" | null`, the rule of this threshold (`null` when there is no threshold).

## How agents work

How agents work is set up on the site and carried out by the tray app. A workspace has one set of settings and may have
several computers, with the projects divided between them ("Workspace computers"). The app itself keeps the project
folders, the paths to the agents' programs, sounds and launch at login.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/automation` | | `{ automation: Automation \| null, computer: Computer \| null, computers: Computer[], criteria: Criteria }` | member, agent |
| `PUT /workspaces/{slug}/automation` | `Automation`; `paused`, `pushMain`, `computerId`, `projectComputers` and `projectHelpers` may be left out | `{ automation }` | owner; an agent only while there are no settings, 403 after that |
| `PUT /workspaces/{slug}/automation/path` | | 204; issues go the usual way through the statuses again, see `usualPath` | owner |
| `PUT /workspaces/{slug}/automation/paused` | `{ paused }` | 204; 409 without settings | owner: all work; agent: its own computer |
| `POST /workspaces/{slug}/automation/pauses` | `PauseInput` | 201 `{ pauses: Pause[] }`; 409 without settings | owner |
| `DELETE /workspaces/{slug}/automation/pauses/{id}` | | 204 | owner |
| `PUT /workspaces/{slug}/computer` | `{ version, agents, projects }` as in `Computer`, `shipping` from "Releases", `testBuilds` and `peer` from "Test builds", `articles: true` if it takes the stages of articles | 204 | agent |
| `POST /workspaces/{slug}/computers` | `{ installation, os, name, specs? }` | 204 | agent |
| `PATCH /workspaces/{slug}/computers/{id}` | `{ name?, paused?, notes?, tags? }`: up to 80 characters of the name, 2,000 of the notes, 20 tags of up to 40 characters, which replace all of them | 204 | owner |
| `DELETE /workspaces/{slug}/computers/{id}` | | 204: the app's keys are revoked, its projects have moved to the main computer | owner |

```ts
type Automation = {
  paused: boolean;                // a pause of all work is in effect, see pauses
  pauses: Pause[];                // pauses in effect, oldest first
  maxParallel: number;            // 1–10
  maxPerProject: number | null;   // 1–10, null: no limit
  maxRunsPerDay: number | null;   // 1–500, null: no limit
  maxHeavy: number;               // 1–4, how many slots for heavy programs a computer has, docs/heavy-queue.md
  heavyAuto: boolean;             // slots by load: the app works out their number, maxHeavy has no effect
  heavyMinutes: number;           // 1–240, how many minutes one heavy program may run before the app stops it
  memoryGuard: boolean;           // the app starts nothing new while the computer's memory runs short, docs/heavy-queue.md
  agents: {                       // all active agents, by creation date
    id: string; enabled: boolean; // one that is off takes no issues in any step
    model: string; effort: string; mode: string; // an empty string: the app's default
    fallbackId: string | null;    // who does its issues while its subscription limit is used up; null: the issues wait
  }[];
  projects: string[];             // the projects agents work in; an agent gets only the projects of its computer
  pushMain: string[];             // projects whose issues are finished only in the main branch on the server
  computerId: string | null;      // the main computer; null: there is none
  projectComputers: Record<string, string>; // projects given to a chosen computer; the main one takes the rest
  projectHelpers: Record<string, string[]>; // the other computers a project is shared with, without the first one
  path: Step[];                   // GET only: how issues go through the statuses, in the order of statuses
  usualPath: boolean;             // GET only: this is the way the API lays by itself
  projectPaths: Record<string, Step[]>; // GET only, for an app: the same path with the agents of the project's own team
  leadId?: string;                // PUT only: who leads if the workspace has no lead yet, see "Team"
};

// In the status statusId whoever `who` stands for does kind and moves the issue to toId.
type Step = {
  kind: "groom" | "work" | "review"; // writing up, work, evaluation
  statusId: string;               // where the step takes issues from; not a completed or canceled one
  who: "lead" | "performer" | "checker"; // of the team: groom is for the lead, work for the performer, review for the checker
  agentId: string | null;         // the lead for groom, the agent of the status for work, the checker for review; null: there is none
  memberIds: string[];            // always []: apps before the team expect it
  progressId: string | null;      // work: where the app moves the issue when the agent starts; null: it stays
  toId: string;                   // where the issue goes next; for evaluation, if the work is not below the threshold
  returnId: string | null;        // evaluation: where work below the threshold goes; null for other steps
};

// A pause of all work, a project, a kind of work or one issue: at most one of projectId, work and issue is set.
type Pause = {
  id: string;
  projectId: string | null;
  work: Work | null;
  issue: { id: string; identifier: string; title: string } | null;
  stop: boolean;                  // the app stops runs started before the pause; false: they finish
  until: string | null;           // when the pause ends by itself; null: until somebody lifts it
  createdAt: string;
};
type PauseInput = {
  projectId?: string; work?: Work; issue?: string; // DOM-12 or the issue's id; nothing: a pause of all work
  stop?: boolean;                 // false by default
  until?: string | null;          // a minute to 30 days from now
};
// issues: ordinary issues and their comments and requests of clients, assets: 3D models of a set and of a game build,
// models: all other 3D models.
type Work = "issues" | "videos" | "articles" | "models" | "assets" | "builds" | "analyses";

type Computer = {
  id: string; name: string;
  os: "macos" | "windows" | "linux" | null; // null: the app is old and does not report the system
  main: boolean;                  // the main computer
  version: string;                // the app's version; empty until the computer has reported
  agents: {
    id: string; installed: boolean; // whether the agent's program was found
    modes: string[]; efforts: string[]; models: string[]; // what to choose from; the first mode is the default
    running: string[];            // numbers of the issues it is working on
    // The subscription limit is used up, the agent takes no work before until. known: false: it is not known when
    // the limit resets, and at this time the agent simply tries again. Old apps do not send the field.
    limit: { until: string; known: boolean } | null;
  }[];
  projects: string[];             // projects a folder is chosen for
  leases?: boolean;               // the app takes leases of issues, so it can share a project; earlier ones do not
  live?: boolean;                 // the app can show what it is busy with now; earlier ones do not report it
  specs: ComputerSpecs | null;    // the hardware; null: the app is old and does not report it
  tags: string[];                 // what the owner says it has, "What an issue requires"
  notes: string;                  // what agents are told of this computer, "Rules for agents"
  pausedAt: string | null;        // since when this computer alone takes no work; null: it is not paused
  reportedAt: string | null; online: boolean; // online: the report is at most 150 seconds old
};
// What the app has found out; empty or 0: the system does not tell. memory is in bytes, texts are cut to 120 characters.
type ComputerSpecs = { osVersion: string; arch: string; cpu: string; cores: number; memory: number; gpu: string };
```

- A project from `projects` without a folder on the computer (it is not in `Computer.projects`) takes issues too: the
  agent starts in the user's home folder. The site shows such a project in "Settings → Projects". The exception
  is building a project with agents: without a folder the app runs none of its stages and no 3D models for it.
- A workspace has one path, and it is not a setting: the API lays it with the first settings. The lead writes issues up in
  the backlog and moves them to the first `unstarted` status that is not an agent's, and there they wait for a person. Each
  agent has a work step from its own status ("Statuses") and hands the work in, the checker evaluates it. Work below the
  threshold goes back to the status of the agent that did it, a person's to `returnId`. The API goes by the statuses a workspace comes with, and where one of them is gone, by those
  of its type. A path set up before that stays until an owner sends `PUT …/automation/path`. From one status only one step
  takes issues.
- Where the lead writes issues up, the site asks for one text instead of a title and a description: it becomes the
  description, its first words the title, and the lead writes both anew.
- When a status is deleted or becomes a completed or canceled one, the step that starts in it goes too. If other steps lead
  there or no work step is left, the API lays the usual path through the rest of the statuses.
- `PUT …/automation` does not change the path: `path`, `projectPaths` and the older fields of apps are accepted and ignored.
- Agents missing from the `PUT` body keep their settings, and without `paused` the pause stays as it was.
  Without `maxHeavy`, `heavyAuto`, `heavyMinutes` and `memoryGuard` the previous values stay too; new settings get 1,
  `false`, 60 and `false`.
- The agent determines the load on the computer (`light`) in the `groom` step, when it moves the groomed issue on. If
  `light` is still `null` when the work is about to start, the app runs the agent for a short check (`check`). It
  records `light`, after which the issue waits in the queue for the work itself. People do not choose the load; the site
  only shows it.
- A run that waits for a slot in the queue of heavy programs keeps its place in `maxParallel`. Only a light issue may
  start past those that wait, and at most three light runs go on at once. The other limits and pauses apply to it. If the
  agent changes `light` to `false` during the work, the issue returns to the queue. The rules are in "Places of those who
  wait" and "Light issues" in `docs/heavy-queue.md`.
- The app runs analyses and references outside `maxParallel` and `maxPerProject`, beside ordinary issues: there the
  agent only reads, searches the internet, writes and draws. These are the stages of idea analysis, `analysis` and
  `references` of building a project, `references`, `motion_references` and `asset_plan` of 3D models. A computer has at
  most five such runs at once. Pauses, the daily limit, the subscription limit and the queue order apply to them, and
  they wait during a measurement too.
- Subscription limit: when an agent's program refuses because of it, the app stops the run without a comment, does not
  count it as a failure and does not spend the daily limit on it. The agent takes no work until `limit.until`, then
  continues the same session. Starting a run by hand from the app's queue ends the wait.
- The agent's own image tool may have a limit apart from the subscription's, which only the agent sees. It runs
  `domovoi pictures-limit [--minutes N]`, and the app ends the run in the same way: no comment, no failure, nothing spent
  of the daily limit. Until the reset (an hour when it is not known) that run and all the agent's stages that draw,
  `references` of building a project, `references` and `motion_references` of 3D models, wait in the queue with
  `agent_limit`; then they go on, the one that was cut short in the same session. The agent's other work and the drawing
  of other agents go on. The app keeps this on the computer, so `limit` in its report does not show it. A start by hand
  starts only the chosen run.
- While an agent waits for its limit to reset, the issues of its work steps, along with the load check, are taken by
  `fallbackId`, if it is turned on and is not waiting itself. The issue stays in the same path step, and whoever took it
  becomes the assignee. Comments, evaluation, backlog grooming, videos, 3D models and builds wait for their own
  agent. An analysis stage with no chosen agent is taken by any agent that has limit left. `fallbackId` is another
  active agent of the workspace, otherwise 400; when that agent is turned off, the field becomes `null`.
- Apps from before the version with paths read the old fields: `afterTestingId`, `groom: { agentId, fromId, toId }`,
  `council: { statusId, memberIds, summarizerId, toId }`, `review: { agentId, statusId, toId, returnId }`. `GET` derives
  them from the first steps of the path; `council` is always empty.
- Councils are gone: the app still holds them on servers of earlier versions, and only those are meant where a council is
  mentioned below.
- `model`, `effort` and `mode` are up to 100 characters: Latin letters, digits and `-_.:/[]@`, not starting with a
  hyphen. They go into the command that starts the agent, and only the app knows the list of allowed values, so it
  replaces a mode or level it does not have with the default.
- The mode without checks is turned on like the others, without confirmation in the app.
- An agent that takes an issue in a work step becomes its assignee: before the run the app sends `assigneeId` with the
  agent's key, replacing the previous assignee, and with `progressId` also the step's `statusId`. Backlog grooming
  and answering a comment do not change the assignee.
- The app reports on every change and once a minute. Only a report that differs from the last one or came after a break
  gives an event in the stream. There is no event for a computer that has disappeared.
- A pause: the app does not start the runs it covers. They stay in the queue the app sends to the site, where a person can
  start any of them by hand, but the app's own window lists only what its computer is going to take. With `stop` it stops the runs started before the pause's `createdAt`. After the pause a stopped run continues
  the same agent session. A run of a 3D model part (`DOM-12#2`) is covered by a pause of the issue `DOM-12`.
- Pauses add up: a project may be paused while all work is, and stays paused when the rest is resumed. A run is stopped
  if any of the pauses that cover it says `stop`.
- A pause of the same target replaces the previous one: `stop` and `until` are taken from the new request, `createdAt`
  is the time of the replacement. An expired pause does not appear in responses. A project from another workspace gives
  400, an unknown issue 404.
- `paused` is a pause of all work with no end time and no stopping. `PUT …/automation/paused` and `paused` in `PUT
  …/automation` set and lift it; lifting it also removes a pause of all work that has an end time or stops runs. They do
  not touch pauses of a project, a kind of work or an issue. Apps from before partial pauses know only `paused`.
- A computer is paused by the button of its app (`PUT …/automation/paused` with an agent's key) or by an owner on the site
  (`PATCH …/computers/{id}`). The other computers go on, also with the projects they share with it; what only it may do
  waits: work cut short there, its own projects and, on the first computer of a shared project, councils and measurements.
  Runs already started finish.
  In `GET …/automation` its app gets `paused: true` and one more pause of all work, a person gets `pausedAt` of the computer.
- When an app resumes a computer that is not paused while all work is, the answer is 409: that pause is lifted on the site.
  An app that has not told of its computer yet pauses all work, as before.
- The app creates the first settings on its first launch after signing in. If it kept them itself before that (versions
  up to and including 0.4), those are the ones that get to the site.

### Team

The team is who does the work of agents: the lead and the roles (`backend/src/roles.rs`). A workspace has one team for all
its projects; a project may add roles of its own and have its own version of a role of the workspace. A workspace has no
roles until somebody adds them. Without agents there is no need for a lead: Domovoi is a plain issue tracker then.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/roles` | | `{ roles: Role[], standards: Record<Skill, string>, askStandards: { from: Skill; to: Skill; mode; max }[] }`: of the workspace and of all its projects, the lead first | member, agent |
| `POST /workspaces/{slug}/roles` | `RoleInput` and `projectId?`, `baseId?`, `skill?` | `{ role }` | owner |
| `PUT /workspaces/{slug}/roles/{id}` | the whole `RoleInput` | `{ role }` | owner |
| `POST /workspaces/{slug}/roles/{id}/accept` | | `{ accepted: number, waiting: number }`: 3D models that waited for a person pass by `autoAccept` | owner |
| `POST /workspaces/{slug}/role-files`, `POST …/role-files/{id}/complete` | as with the files of the stages of videos | `{ file: StageFile }`; it gets to a role when the role is saved with its id | owner |
| `DELETE /workspaces/{slug}/roles/{id}` | | 204: its issues are left without a role, so the lead takes them | owner |

```ts
type Skill = "lead" | "artist" | "modeller" | "animator" | "checker" | "developer" | "sound" | "writer" | "researcher" | "sales" | "custom";
type RoleInput = {
  name: string;                   // 1–40 characters, unique in the workspace or in the project
  summary?: string;               // when to give work to it, up to 500 characters: the lead chooses by these words
  craft?: string | null;          // how it works, up to 10,000 characters; null: the standard text of its skill
  instructions?: string;          // what the owner adds, up to 10,000 characters
  enabled?: boolean;
  hands?: { agentId: string }[];  // who does the work, up to 6, each on the model of its own settings
  autoAccept?: AutoAccept | null; // null: a person accepts its work on 3D models; only for artist, modeller, animator, checker
  files?: string[];               // ids of files its agents get with every 3D model, up to 20; for lead, checker and those three
  asks?: AskRule[];               // whom it may ask, where that is not the standard; left out, it stays
};
// always: every time, not for a checker; average and minimum, only for a modeller: when the average or every score of the
// checker is not below threshold (from 0.1 to 10, to one decimal). See "3D models". For the checker itself average and minimum
// say when an issue goes back, null: never. See "Evaluating issues in a status"
type AutoAccept = { rule: "always" | "average" | "minimum"; threshold: number | null };
type Role = Omit<Required<RoleInput>, "files"> & {
  files: StageFile[];
  id: string; skill: Skill;
  projectId: string | null;       // null: a role of the whole workspace
  baseId: string | null;          // the role of the workspace this is the project's version of
  createdAt: string;              // of roles with one skill the project's own goes first, then the older one
};
```

- The lead (`skill: "lead"`) is one agent. It writes issues up, chooses a role for them and does the ones that have neither
  a role nor an assignee. A project may have a lead of its own. Without a lead agents do only what is given to them by name.
- `skill` tells Domovoi which work comes to a role by itself: a `checker` gets the evaluation of issues, and an `artist`, a
  `modeller`, an `animator` and a `checker` the stages of 3D models and references (see "3D models"). A `researcher`, a
  `writer`, a `checker` and an `artist` get the stages of articles (see "Articles"). `sales` sorts out requests of clients
  (see "Deals"). The other roles get what the lead or a person gives them. The standard texts are `backend/src/roles/<skill>.md`; they change with the server
  until the owner edits them, and a text saved word for word counts as unedited.
- In a project a version (`baseId`) replaces the role of the workspace, and the lead of the project replaces the lead. The
  role of an issue is always the id of the role of the workspace: its version is found by the project of the issue.
- Work starts only from the status of an agent, and that agent does it. In the other statuses `performers` only says whose
  the issue would be: a person's is that person's, an agent's is that agent's, otherwise the hands of the role by turns, by
  the number of the issue, or the lead. The API goes by it when it gives an issue out itself ("Requests between roles").
- A role does not choose a model: `model` of `performers`, of the workers and parts of a 3D model and `agentModel` are empty,
  except for what began on another model before that. The app then takes the model from the settings of the agent.
- Where a step is for the `checker` and there is none, no agent takes issues from that status: a person looks at them.
- What a person has chosen, a role or an assignee, stays: the lead only fills in what is empty.
- An agent that is disconnected leaves its roles.
- With the first settings of a workspace the app names the lead (`leadId`). Agents named in the steps of older paths have become
  part of the team: whoever wrote issues up is the lead, whoever evaluated them is the checker, with the threshold of the step.

### Requests between roles

An agent at work may ask another role for something its issue needs: a modeler asks the artist for references, the lead asks
for a sound (`backend/src/requests.rs`). It writes the task itself, ends its run and is started again in the same session once
everything it has asked for is done.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `POST /workspaces/{slug}/issues/{id}/requests` | `{ role, items: { title, task }[], approvalId? }`: the name or id of a role and 1–5 things | `{ granted, requests: RoleRequest[] }` | the agent that does the issue |
| `POST /workspaces/{slug}/issues/{id}/requests/{requestId}` | `{ allow: boolean }` | `{ requests }`; 409 if it is decided already | person |
| `POST /workspaces/{slug}/issues/{id}/request/return` | `{ comment }`; `id` is the result | `{ requests }` of the issue that asked | the agent that asked |

```ts
// no: may not; ask: a person decides each time; free: by itself, up to max (1–5) things for one issue, after that a person decides
type AskRule = { roleId: string; mode: "no" | "ask" | "free"; max: number }; // roleId: always of the role of the workspace, if it has one
type RoleRequest = {
  id: string; state: "asked" | "granted" | "declined";
  role: { id: string; name: string; skill: Skill };
  items: { title: string; task: string }[];
  issues: (IssueBrief & { model: boolean; returns: number })[]; // what came of it; model: read it as a 3D model
};
```

- Who may ask whom is set in `asks` of the role that asks. What is not there goes by `askStandards`, by the skills of the two
  roles; a pair that is not there either is `no`. Nobody asks the lead and the checker. An agent named in an issue without a
  role asks by the rules of the lead. An agent hears whom it may ask together with the rules for agents.
- Everything asked for becomes a sub-issue with the priority of the issue that asked, and that one is blocked by it. A request to
  the `artist` makes a reference, to the `modeller` a 3D model, to the `animator` an animation, all of them without a
  brief; the other roles, and a second role of the same skill, get an ordinary issue in the status of the first of its
  performers that takes issues of the project, or in Todo if there is none.
- The agent that asked judges the result, not a person: drawings pass by themselves, and an ordinary issue that an agent
  moves to a status where only a person would look at it is completed. A model and an animation still wait for a
  person unless the role has `autoAccept`. A result can be sent back twice.
- An ordinary issue that was in progress goes back to the status of its agent; a 3D model stays at its stage.
- What the rules do not let the agent decide becomes its question: a comment, `questionId` and a request in the state `asked`. The
  agent goes on either way, with the result or without it. A new request replaces the one that is still `asked`. If a person
  answers with a comment instead, the agent passes its id as `approvalId`: it allows one request, even one that is `no`.
- Only an ordinary issue or a 3D model may ask, not a video, a goal, an evaluation, a build or a part of a model. No more than
  three requests stand one behind another, and a role that waits for the work itself cannot be asked (409).
- In the CLI these are `domovoi ask` and `domovoi send-back`, in the local MCP `ask_role` and `send_back`. While writing an issue up
  the lead may ask too: the issue moves on, and whoever does it starts when the results are there.

### Rules for agents

What the owner wants of agents is kept by the API (`backend/src/rules.rs`), so that it is the same on every computer. The app
tells it to an agent before the task and writes nothing into the files of a project: AGENTS.md and CLAUDE.md belong to the
repository, and the agent's own program reads them.

| What | Where it is set | What it is for |
| --- | --- | --- |
| Domovoi's own instructions | `desktop/prompts/`, with a version of the app | the `domovoi` command, questions, heavy programs |
| Common rules | "Settings → Rules" | the order of work, commits, language |
| Role in the team | "Settings → Team" | how this kind of work is done, see "Team" |
| Rules of a project | the menu of the project's page | what is particular to agents' work in it |
| AGENTS.md, CLAUDE.md | the repository | the code: how it is built, checked and written |
| Notes on a computer | its card in "Settings → Computers" | paths, programs, what must not be touched |

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/rules` | | `Rules` | member, agent |
| `PUT /workspaces/{slug}/rules` | `{ text: string \| null }`, up to 10,000 characters | 204; `null` brings the standard text back | owner |
| `PUT /workspaces/{slug}/projects/{id}/rules` | `{ text }`, up to 10,000 characters, empty: none | 204 | owner |
| `GET /workspaces/{slug}/rules/text?project=&computer=&role=` | | `{ text, role }`; 400 for an unknown project or computer | member, agent |

```ts
type Rules = {
  text: string;                     // the common rules in force
  custom: boolean;                  // false: it is the standard text
  standard: string;
  projects: Record<string, string>; // by the id of the project, only those that have rules
};
```

- The standard text is `backend/src/rules.md` and changes with the server until the owner edits it. The same text saved word
  for word counts as unedited. Empty common rules are allowed and stay empty.
- `rules/text` is the only place that puts the rules together, so the site shows what an agent gets. A part without a text is
  left out, and without any the answer is an empty string. An agent always gets the notes of its own computer; for a person
  `computer` says whose.
- `role` is the id or the skill of the role the agent works in, or empty for work without one. With it `text` also has what
  the role is told and the list of roles an agent may give work to. The field `role` of the answer is only what the role is
  told: evaluations get it before their own task. Without `role` the answer has neither, as for apps before the team.
- Domovoi's own instructions come first. Then the narrower wins: the issue, the rules of the project, its AGENTS.md or
  CLAUDE.md, the common rules. The text says so to the agent.
- The app reads the text before every run, also when it resumes a conversation, and starts no run if the site does not give it;
  an API without rules gives none. Analyses, evaluations and orders of outside services do not get it: they have a narrow
  task of their own.
- Sessions a person starts get the common rules and the notes when they connect to the app's MCP server, the rules of a
  project with its issues (`projectRules`). So do programs that use `POST /mcp`: there it is `project.rules`.

### The main branch on the server

For the projects in `pushMain` the shared truth is the main branch of the git server `origin` (`origin/HEAD`), not the
local one. It is off for a new project, because a push may start a deployment. `PUT` without the field leaves it as it was,
an unknown project gives 400. The API only keeps the setting, the tray app follows it (`desktop/src/mainline.js`):

- Before a run that works on an ordinary issue or answers a comment on it the app runs `git fetch origin` in the project
  folder. It does not touch the files there. The agent learns the newest commit and the rules from
  `desktop/prompts/main.md`: start from the server's branch, bring it in and check again before merging, push without
  force, start over if the server refuses. If the fetch fails, the run starts anyway and the agent is told so.
- `domovoi update` with a new status is refused while commits the agent made for the issue are not in the server's main
  branch. This concerns the status the work step leads to and every status of the `completed` type, so issues blocked by
  this one do not start early. Commits squashed or rebased on the server count by their changes. Commits of earlier runs of
  the issue on this computer count too, those of other repositories and of removed branches do not.
- The agent pushes itself, with the owner's access to the server and within its mode. Where its sandbox has no network and
  nobody can approve the push, it asks the owner on the issue. The app itself never pushes to a branch.
- Saving an accepted 3D model or animation (`saving`, `saving_animation`) follows the same rules, also in answer to a comment
  at these stages: `domovoi model-submit` is refused until the commits are in the server's main branch.
- A person may move the issue at any time. Building a project with its automatic models, the other stages of 3D models, videos
  and posts do not follow this setting.

### Workspace computers

Each installation of the tray app is a separate computer with its own system, name and projects
(`backend/src/computers.rs`).

- `installation` is a UUID that the app makes up once and keeps: after signing in again it is the same
  computer. The API knows which computer it is by the key the request came with, and the key is tied to it by signing in
  ("Signing in the tray app") and by `POST …/computers`. The second way is for apps that signed in before the update.
- `name` from the app is only the first name: the computer's name in its system. After that the owner changes it on the
  site, and signing in again does not touch it.
- The app tells the system and the hardware (`specs`) when it signs in and each time it starts. People see the hardware on the
  computer's card in "Settings → Computers"; nothing is decided by it.
- `tags` are set by an owner on the same card: a game engine with its version, a program, a device. Issues may require them and
  the system of the computer ("What an issue requires").
- One computer works on a project, the one chosen in `projectComputers` or the main one, unless the project is shared ("A
  project on several computers"). The main one also takes
  analyses without a project. It is `computerId` or, until the owner has chosen it, the computer connected first.
- While a computer is offline, its projects wait: they do not move to another computer by themselves. When the owner
  gives a project to another one, the previous computer stops the runs of this project, and the new one starts with its
  own folder and a new agent session. If the previous one is silent, its issues wait until their leases run out.
- `projectComputers` and `projectHelpers` in `PUT …/automation` replace the previous distribution entirely. Without them and
  without `computerId` it stays as it was. An unknown computer gives 400.
- The agents' settings and run limits are shared, but each computer counts its own runs: `maxParallel: 3` on two
  computers means up to six issues at once.
- A computer disappears with its last key: the app has signed out or the owner has disconnected the computer. Its
  projects move to the main one.
- For an agent `computer` is its own computer, for a person the main one, if it has ever reported. `computers` is all of
  them, the main one first.
- Apps from before this version do not report themselves. All of them together are one computer without `os`, named
  "Computer". After an update the first of them takes its place along with the name, if it was changed, and the
  projects.

### A project on several computers

The owner shares a project with more computers in `projectHelpers`: they help the first one, that of `projectComputers` or the
main one. They take issues from one queue: nothing is divided between them in advance. Each of them gets the project in its
`projects` and reads the same queue; whichever has a free place takes a lease of the next issue it can do, and with that the
issue leaves the queue of the others.

- A computer joins in once its app and that of the first computer have `leases: true` in their reports, and once agents have
  finished creating the project. Until then the first one works alone.
- Each needs a folder of the project: without it the issues wait there (`no_folder`) and are taken by the others.
- A shared project has to be in `pushMain`, otherwise 400: the computers meet only in the main branch on the server.
- An issue goes to the first computer that has an agent for it and a free place. When its run has ended, the next one, such
  as an evaluation, a reply or work sent back, is in the queue for all again. If another computer takes it, the commits are
  fetched from the server, and the agent begins a new conversation and is told that work was done before.
- A run of the kinds `work`, `comment`, `video` or `model` makes the computer the home of the issue. The issue waits for its
  home (`home` in the queue) only if no other computer can go on from there: its commits could not be saved on the server, its
  work was cut short (a failed run, a pause that stops runs, a subscription limit) and the home is not away (below), or it is
  a video or a 3D model, whose files may be only there. A check, a write-up and a council do not make a home.
- The order of the queue is one too (`order` in "Leases of issues"): a row dragged in the app of one computer moves on all.
- After a person stops a run, the issue is kept from the other computers for a minute, so that it can be moved.
- If the home does not have the agent of the next step, another computer goes on, and with work or a reply becomes the home.
  An evaluator is told what the server's main branch is at, as its own folder may be behind.
- The owner may start an issue on another computer by hand, when no agent works on it: that one becomes its home, and goes on
  from the commits that are saved. The home also ends when its computer no longer works on the project.
- An evaluation is done by one computer from the first criterion until the report is out.
- Councils, measurements, releases, orders of integrations and analyses stay on the first computer: a council needs all its
  members, and numbers of different computers cannot be compared.
- Limits are counted by each computer, `maxPerProject` too.

### Taking over from a computer that is away

In a shared project work that was cut short does not wait for a computer that has been switched off or has lost its connection:

- While an agent works on an issue or answers a comment on it, the app pushes the commits it has made for the issue to `origin`
  every five minutes and once more when the run ends (`desktop/src/saves.js`). They go to `refs/domovoi/DOM-12/1`, one number
  for each line of work. These are not branches: they start no checks or deployments, but whoever can read the repository can
  fetch them. When the commits are in the main branch, the refs are deleted; those of an issue canceled before that stay.
- Only commits of the issue are pushed. If its branch has a commit made by somebody else that is not on the server, or the
  server refuses, nothing is saved, and the log of the run says why. Hooks of the repository are not run, Git LFS files are
  sent. Changes that are not committed are not saved: `desktop/prompts/main-shared.md` asks the agent to commit as it goes.
- The app tells the site in `home` whether everything is saved and what is unfinished. If the home has been silent for 15
  minutes and everything was saved, the issue has no home for the others any more: the first of them with a free place takes
  it, also from the status for work, and becomes its home. If something was not saved, the issue waits for its computer or for
  a start by hand.
- The app there fetches the commits before the run, and the agent learns of them from `desktop/prompts/moved.md`. The
  conversation does not move, so a new one begins. If the commits cannot be read, the run does not start over but fails.
- A computer that comes back stops its agent on the issue, does not replace what the other one has saved, and waits as the
  others do.
- Videos and 3D models are not taken over by themselves: their files may be only on their computer.
- If the app or its computer dies during such a run and comes back sooner, the run starts again there.

### Leases of issues

A computer holds an issue while its agents work on it (`backend/src/leases.rs`, `desktop/src/leases.js`), so two computers
never do the same work: not when a project is given to another one, nor when the connection is lost. Only the key of an app
that has told its computer may ask, others get 403.

| Request | Body | Response |
| --- | --- | --- |
| `GET /workspaces/{slug}/leases` | | `{ now, leases: { issue, part, computer, until }[], marks: { [issue]: { [name]: value } }, homes: { [issue]: computerId }, unfinished: { [issue]: status }, lacks: { [issue]: string[] }, order: string[] \| null }` |
| `POST /workspaces/{slug}/leases` | `{ issue, part?, readAt?, begins?, moves?, home? }` | `{ seconds }`; 409: another computer works on it or is its home, or, with `begins`, this one lacks what it requires, 404: it is not for this computer |
| `PUT /workspaces/{slug}/leases` | `{ leases: { issue, part }[] }`, up to 200 | `{ kept: { issue, part }[] }` |
| `POST /workspaces/{slug}/leases/release` | `{ issue, part?, marks?, home?, stopped? }` | 204; 409: this computer no longer holds it |
| `PUT /workspaces/{slug}/queue` | `{ order: string[] }`, up to 2000 | 204 |

- `issue` is DOM-12. `part` is empty for the issue itself, a number for a part of a 3D model, `e` for its evaluation: these
  are held apart. Analyses and orders of integrations have claims of their own.
- The app takes the lease before a run, prolongs all of them with one request a minute and gives each back when its run ends. A
  lease lasts 15 minutes. All agents of a computer hold it together, and the app takes it again after a restart.
- `leases` in the list are only those of other computers. `readAt` is `now` of the list the queue was made from: an issue
  another computer has given back since gives 409, as its work may already be done. The app then reads the site again.
- `stopped`: a person has just stopped the run. The lease then lasts one more minute, which only this computer may use.
- `order` are the ids of the queue (DOM-12, DOM-12#2) in the order the owner has given it on any of the computers; `null`: nobody
  has yet. `PUT …/queue` replaces it. What it does not name follows the usual order.
- `lacks` are the issues that require what this computer does not have, with that ("What an issue requires").
- `homes` are the issues that wait for another computer of the project, their home. `begins` makes the computer that takes the issue its
  home; `moves`, with it, takes the issue from its home: the app sends it for a start by hand and when the home does not have
  the agent.
- `home` is `{ saved: boolean, unfinished: string | null }`, for the home of the issue: whether its commits are on the git
  server, and the name of the status its work was taken from until it is done. A new home starts with `false` and `null`;
  without the field it stays as it was. `unfinished` in the list are the issues left so by a computer that is away.
- A lease that has run out is still prolonged while nobody else has taken the issue: a computer that wakes up goes on. If the
  site does not prolong it, or has not answered until three minutes before its end, the app stops the agent. This is
  neither a failure nor a finished run: the work goes on in the same session if the computer gets the issue again.
- A lease does not reach git: outside shared projects a stopped agent has left its commits on its computer, and the next one
  starts without them.
- `marks` tell other computers what the status of the issue does not: `council:<agent>` (has voted), `groom` and `work` (when it was
  finished), `stage` and `stage#<part>` (`stageAt` of the stage that had its run), `answered:<agent>` (the time of the last owner's
  comment answered), `unanswered:<agent>` (the same for comments the agent failed on twice: they wait for a newer one), `givenUp` (`updatedAt` of the issue the agents failed on twice). An empty value takes the mark back.
  Only the computer that holds the issue leaves them, together with the lease. The list has those of issues that are open or
  were marked in the last 14 days, in the projects of the computer that asks.
- Sessions of agents stay on their computer, and so does interrupted work outside shared projects.
- An app from before the leases does not ask for them, and an older server answers 404: then everything works as before, one
  computer for a project.

### A computer right now

The "Now" page on the site shows the load of each computer, heavy programs, runs with the last lines of their logs and the
queue. It puts the queues of all computers together (`sharedQueue` in `frontend/lib/live.ts`): an issue is there once, and not
at all once one of them works on it. The app sends this only while somebody keeps the page open. Everything is held in the API's memory
(`backend/src/live.rs`): the logs do not get into the database, and after the API restarts the page waits for a new
answer from the app.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/computer/live?computer=` | | `{ live: Live \| null }` | member |
| `PUT /workspaces/{slug}/computer/live` | `Live` | `{ watched: boolean, commands: Command[] }` | agent |
| `POST /workspaces/{slug}/computer/commands?computer=` | `Command` | 204; 409 if the computer is silent, the run has ended or the issue is not in the queue | owner |

```ts
type Live = {
  load: {                         // percent and bytes; null: the system does not report it
    cpu: number; cores: number; memoryUsed: number; memoryTotal: number; swap: number | null; gpu: number | null;
  };
  heavy: {                        // docs/heavy-queue.md
    slots: number;                // how many slots there are now
    most: number | null;          // how many without other programs' load; null: the owner sets the number
    shortOf: "memory" | "cpu" | "gpu" | null; // what other programs have taken up, if slots is less than most
    lowMemory: boolean;           // the next program has its slots and waits for free memory (memoryGuard)
    running: Program[]; waiting: Program[];
  };
  running: (Job & {
    seconds: number;
    waits: boolean;               // the run only waits for a slot for a heavy program
    stopping: boolean;            // stopped, the agent's program is still closing
    wrapUp: "ready" | "asked" | null; // can be asked to wrap up, already asked; null: cannot, or an earlier app
    lines: string[];              // the last lines of the log; members other than owners get []
  })[];
  queue: (Job & {                 // the start of the queue in the order the app takes it
    state: "next" | "waits" | "paused" | "no_folder" | "blocked" | "agent_limit" | "daily_limit" | "project_limit"
      | "memory"                  // memoryGuard: there is not enough free memory for one more run
      | "elsewhere"               // another computer works on it; only earlier apps, others leave it out of the queue
      | "home"                    // only another computer can go on with it, see "A project on several computers"
      | "unfit";                  // this computer lacks what the issue requires, see "What an issue requires"
  })[];
  queueTotal: number;             // the whole queue
  runsToday: number;
};
type Job = {
  id: string;                     // DOM-12, DOM-12#2 for a 3D model part, the report's id for an analysis
  title: string; agentId: string; kind: Run["kind"]; projectId: string | null;
};
type Program = {
  job: string; program: string;   // the run and the program
  exclusive: boolean;             // takes all slots
  slots: number | null;           // how many slots it takes or waits for; null: an earlier app
  seconds: number;                // how long it has been running or waiting
  limit: number | null;           // the limit in minutes; null: still waiting for a slot
};
type Command = { action: "stop" | "wrapUp" | "start"; job: string };
```

- `computer` is the computer's id, the main one without it. Each computer has its own event, state and commands.
- The page asks every 3 seconds while it is visible. After 15 seconds without requests the API considers that nobody is
  looking at it and answers the app `watched: false`: the app sends nothing until the next event.
- If the page is open and there is no fresh data, agents receive `data: computer` in the stream. It goes only to a
  computer that is online with `live: true` in its report: earlier apps would take it for a change of issues.
- In response to the event the app sends its state every 2 seconds. After 15 seconds without it `live` is `null` again.
- The app picks up commands with the response to `PUT` and carries them out like its own buttons: `stop` closes the
  agent and the programs it started, `start` begins work from the queue at once, even when paused and beyond the limits.
  The API drops a command that was not picked up within 30 seconds and does not add a repeated one for the same work.
  Whether it worked is seen in the next `Live`.
- `wrapUp` asks the agent to wrap up: start nothing new, bring what is already started to a working state, hand in the
  work the usual way and write what is left. Agents' programs take no messages while working, so the app interrupts the
  current step and immediately continues the same session with `desktop/prompts/wrap-up.md`. It is one run with one log.
  The command is available with `wrapUp: "ready"`, otherwise 409. A load check, an evaluation, an analysis, a
  measurement and integration orders cannot be wrapped up.
- The log tells about files and commands on the computer, so only owners see the lines. The app sends at
  most 12 lines of 200 characters per run and the first 50 jobs of the queue: the site's proxy accepts up to 256 KB.
- The state and commands live in one API process. If there are ever several instances, they will have to be moved to
  shared storage.

### Load over a day

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/computer/pulse?computer=` | | `{ points: Point[] }` for the last 24 hours, oldest first | member |
| `PUT /workspaces/{slug}/computer/pulse` | `{ points: Point[] }`, up to 1440 | 204 | agent |

```ts
type Point = {
  at: string;                                   // the start of the minute
  cpu: number; memory: number;                  // whole percent, 0–100
  gpu: number | null;                           // null: the system does not report it
  programs: { job: string; program: string }[]; // heavy programs of the runs in this minute, up to 20
};
```

- The app records a point once a minute, even when nobody is looking at the page, and sends them five at a time
  (`desktop/src/pulse.js`). While offline it keeps a day's points in memory.
- The API skips a minute that is already recorded. It does not accept points older than a day, and deletes them.
- Only programs from the queue are visible (`docs/heavy-queue.md`). The chart does not show a program that started and
  ended between two samples.

### Agent runs

The API stores the statistics of runs: the tray app sends every finished run and, when it first connects, the
history collected on the computer. A run is credited to the person who issued the agent's key: connected the app
or created the key on the site. Keys issued before the statistics appeared go to the workspace's first owner.

| Method and path | Body or parameters | Response | Who |
| --- | --- | --- | --- |
| `POST /workspaces/{slug}/runs` | `{ runs: Run[] }`, up to 500 | 204 | agent, its own runs |
| `GET /workspaces/{slug}/runs/stats?since=` | `since` is an ISO time, all time without it | `{ stats: RunStats }` | owner |
| `GET /workspaces/{slug}/runs/models?since=&project=&label=` | ids of a project and a label, together or separately; all runs without them | `{ models: ModelGroup[] }` | owner |
| `GET /workspaces/{slug}/issues/{identifier}/runs` | | `{ runs: IssueRun[] }` by end time | member, agent |
| `GET /workspaces/{slug}/runs/days?since=&zone=` | `since` is an ISO time; `zone` is the time zone used to split into days (`Europe/Moscow`) | `{ days: RunDay[] }`, oldest first | owner |
| `GET /workspaces/{slug}/runs?from=&to=` | ISO times, at most two days apart | `{ runs: EndedRun[] }`, by start time | owner |
| `GET /workspaces/{slug}/runs/issues?since=` | `since` is an ISO time, all time without it | `{ issues: WorkedIssue[] }`, those with the latest runs first | owner |

```ts
type Run = {
  issue: string;                  // DOM-12, DOM-12#2 for a 3D model part; up to 40 characters
  kind: "check" | "work" | "groom" | "comment" | "council" | "summary" | "video" | "article" | "deal" | "model" | "build" | "evaluation" | "analysis" | "measure";
  project: string | null;         // a project of the workspace; a foreign or deleted one counts as no project
  startedAt: string; endedAt: string;
  ok: boolean; tokens: number;
  model?: string | null;          // what the CLI ran on, up to 100 characters; earlier apps do not report it
  effort?: string | null;         // reasoning effort, up to 100 characters; null: unknown or chosen by the program itself
  commentId?: string | null;      // the agent's last comment on this issue during the run
  commits?: RunCommit[] | null;   // up to 50; missing or null: the app does not know about them
};
type RunCommit = {
  repo: string;                   // the name of the repository folder
  sha: string; subject: string;   // repo, subject and paths are up to 200 characters
  url: string | null;             // https://github.com/…, if the commit is already pushed
  fileCount: number; added: number; deleted: number; // the whole commit
  files: { path: string; added: number | null; deleted: number | null }[]; // up to 200 per run; null: not text
};
type IssueRun = {
  id: string; agent: User; kind: Run["kind"];
  startedAt: string; endedAt: string;
  ok: boolean; tokens: number;
  commentId: string | null; commits: RunCommit[] | null;
};
type RunGroup = {
  id: string | null;              // a project, an agent, a kind of work or a workspace; null: no project
  name: string | null;            // for a kind of work, the same code as in id
  runs: number; tokens: number;
  succeeded: number;              // ended successfully
  avgMs: number;                  // average duration
};
type ModelGroup = {               // an agent on one model with one effort in one kind of work; higher scores come first
  kind: Run["kind"]; agentId: string; agent: string;
  model: string | null;           // null: the model was not recorded
  effort: string | null;
  issues: number;                 // different issues; the parts of a 3D model are one issue
  runs: number; tokens: number; succeeded: number; avgMs: number;
  score: number | null;           // the average evaluation score from 0 to 10
  evaluations: number;            // how many evaluations are in it
};
type RunStats = {
  total: RunGroup;                // id and name are null
  projects: RunGroup[]; agents: RunGroup[]; kinds: RunGroup[]; // more tokens come first
  // kinds of work by project, without zero ones; projectId: null: an analysis or a deleted project
  map: { projectId: string | null; project: string | null; kind: string; runs: number; tokens: number }[];
};
type RunDay = { day: string; runs: number; tokens: number }; // YYYY-MM-DD; days without runs are not in the response
type EndedRun = {
  issue: string; kind: string;    // as in Run
  title: string | null;           // null: the issue was deleted or this is an analysis
  project: string | null;         // the project's name
  agentId: string; agent: string;
  startedAt: string; endedAt: string; ok: boolean; tokens: number;
};
type WorkedIssue = {              // an ordinary issue agents worked on (kind work)
  identifier: string; title: string; project: string | null;
  agentId: string; agent: string; // whose successful run is the latest
  outcome: "accepted" | "returned" | "waiting" | "open" | "canceled";
  score: number | null;           // the average score of the latest evaluation (review) from 0 to 10
  tokens: number; ms: number;     // all work on the issue, including before since
};
```

- A run with the same agent, number and `startedAt` is already recorded: the repeat is skipped, the response is the
  same.
- Runs that started no earlier than `since` are counted.
- The app takes the model from the CLI's output if the CLI names it (Claude), otherwise from the settings of the stage,
  the agent or the program itself. The reasoning effort comes from the settings of the agent or the program itself; for
  Antigravity it is part of the model's name.
- `label` selects the runs of issues that have this label now. Analyses have no labels or project.
- An evaluator's report is credited to the last successful run of the same issue and the same kind of work that started
  before the report: `review` to `work`, `video` and `video_check` to `video`, `model` to `model`, `build` to `build`. A
  report's score is the average over its criteria. For a 3D model with sub-issues and a build with several assignees the
  score goes to whoever assembled the result. A project evaluation (`project`) is not part of the comparison.
- In `runs/days` a run belongs to the day it started on. An unknown `zone` gives 400.
- `runs` also includes a run that started before `from` but ended after it. The API does not know about a run that is
  still going: the app sends only finished ones.
- `runs/issues` includes issues that have a `work` run no earlier than `since`. `outcome` is where the issue is now:
  `accepted` is closed without returns, `returned` is closed after a return, `waiting` is waiting for a person's answer,
  `open` is not closed yet, `canceled` is canceled. A return is when the evaluation step returned the issue or when,
  after a successful run, someone other than the agents that worked on it moved it to an earlier status. The history
  stores the names of statuses, so moves to a status that has been renamed since are not counted. Deleted issues are not
  in the response.
- The request body is up to 256 KB: the app sends a long list in parts.

The site shows a run's outcome (`IssueRun`) in the issue's discussion, under the comment `commentId`, or as a separate
line without one.

- The outcome is stored apart from the statistics (`run_results`) and is deleted with the issue; the totals in the
  statistics stay.
- Evaluation (`evaluation`) and load check (`check`) runs give no outcome: their result is a report and a record in
  the issue's history. Runs recorded before this table appeared have none either.
- A comment on another issue is not linked, `commentId` becomes `null`. The same happens after the comment is deleted.
- The outcome gives an event in the change stream: it arrives a few seconds after the comment.
- `desktop/src/commits.js` collects the commits. Git itself records its commands in the run folder (`GIT_TRACE2_EVENT`),
  so commits by the owner and other agents in the same repository do not get into the outcome, while commits from
  another repository or from a deleted worktree do. Commits that are in at least one branch by the end of the run are
  counted, without merges. Uncommitted changes are not part of the outcome.
- Commit subjects, file paths and line counts go to the site. The contents of files stay on the computer.

## Signing in the tray app

The app signs in through the browser and does not see the person's tokens: an owner confirms the sign-in on
the site, and the app receives the agents' keys. The procedure is the one of OAuth for desktop programs
(RFC 8252, PKCE):

1. The app listens on a random port of `127.0.0.1` and opens
   `<site>/connect?port=…&state=…&challenge=…&agent=Claude&agent=Codex`. `challenge` is the
   SHA-256 (hex) of a random `verifier` that stays in the app.
2. The owner signs in, chooses a workspace and confirms. The site requests a code and sends the browser to
   `http://127.0.0.1:<port>/callback?code=…&state=…`, or on refusal to `?error=cancelled&state=…`.
3. The app compares `state`, exchanges the code for keys and returns the browser to `<site>/connect?done=1`.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `POST /workspaces/{slug}/connections` | `{ agents: string[], challenge }` (1–10 names) | `{ code }` | owner |
| `POST /connections/exchange` | `{ verifier, computer?: { installation, os, name } }` ("Workspace computers"), the code in `Authorization: Bearer` | `{ user: {name}, workspace: {id, slug, name}, agents: {agent: User, key}[] }` in the order of the request | the app with a code |

A code lives for 5 minutes and is spent by the first attempt to exchange it, even a failed one; its SHA-256 is stored.
An unknown, expired or spent code and a wrong `verifier` give 401; if the person who confirmed is
no longer an owner, 403. An active agent with such a name (ignoring case) gets one more
key, the API creates the rest. The exchange does not revoke earlier keys: the app does that.

## Assistants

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

## Connector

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

## MCP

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

## Archive

Closed issues and finished analysis reports go to the archive by themselves, projects by a person's decision. A person
returns them from there, and when the term runs out the API deletes them for good along with their files. Both terms are
checked when the API starts and then once an hour.

| Method and path | Body | Response | Who |
| --- | --- | --- | --- |
| `GET /workspaces/{slug}/archive` | | `Archive`, the latest first in each list | person |
| `PUT /workspaces/{slug}/archive/terms` | `{ archiveAfter: 1–30, deleteAfter: 1–180 }` | 204. Days before the archive and days in the archive; 7 and 30 at first | owner |
| `PUT /workspaces/{slug}/projects/{projectId}/archive` | | 204 | person |
| `DELETE /workspaces/{slug}/archive/{projects\|issues\|analyses}/{id}` | | 204, returns it from the archive; 404 if it is not in the archive | person |

```ts
type Archive = {
  // issueCount: everything that will go with the project: issues, videos, 3D models, deals
  projects: { id: string; name: string; color: LabelColor; icon: LabelIcon; issueCount: number; deletesAt: string }[];
  // kind: as in Issue
  issues: { id: string; identifier: string; kind: string; title: string; project: string | null; deletesAt: string }[];
  analyses: (Summary & { deletesAt: string })[];
};
```

- **Issues.** They go `archiveAfter` days after `completedAt` or `canceledAt`, that is, from statuses of the `completed`
  and `canceled` types. Saved 3D models and the launch issues of finished projects go the same way, videos and deals only
  together with the project. An issue in the archive is not in the lists but opens by its number. If it is taken into work again,
  it returns by itself.
- **Models of a set and a launch.** A model ordered by a set or a project launch goes no earlier than
  `archiveAfter` days after they end. A set returns together with its assets. The models are deleted first, and the set
  and the launch issue with the next check; while the set is not in the archive, its assets are not deleted.
- **Reports.** They go `archiveAfter` days after `finishedAt`. Unfinished and `failed` ones stay. A report that
  an unfinished build or a still running analysis of an idea in a niche is reading is deleted after those end.
- **Projects.** Everything in a project is hidden along with it: it is not in `Bootstrap` or in the lists, agents do not
  work on it, recurring issues are not created, bug intake and the request form answer 404, game statistics are not collected. The project's
  settings wait for its return, and its name stays taken. Its issues are not in `Archive`, and their terms stand still
  while the project is in the archive.

Returning something starts its term before the archive anew. New terms also apply to what is already in the archive.

## Admin pages

Only for the site's admin (see "Who is calling"), 403 for everyone else. Read only; there are no issue titles, texts or
files in the responses.

| Method and path | Response |
| --- | --- |
| `GET /admin/overview` | `{ overview: Overview }` |
| `GET /admin/people?q=&offset=` | `{ people: Person[], total }`, newest first |
| `GET /admin/workspaces?q=&offset=` | `{ workspaces: AdminWorkspace[], total }`, newest first |
| `GET /admin/runs?since=` | `{ people: PersonRuns[] }`: people with agent runs, more tokens come first |
| `GET /admin/people/{id}/runs?since=` | `{ stats }`: like `RunStats` from "Agent runs", but with `workspaces` instead of `projects` |

`since` is as in "Agent runs". The admin statistics contain no projects or issue numbers.

Lists come in 50 records starting from `offset`, `total` is how many were found in all. `q` (up to 200 characters) is
searched ignoring case: in the name and `accountId` of people, in the name and address of workspaces.

```ts
type Overview = {
  people: number; workspaces: number; issues: number;          // in all
  newPeople: number; newWorkspaces: number; newIssues: number; // over the last 7 days
  agents: number;          // active
  onlineComputers: number; // tray apps online
};
type Person = {
  id: string; name: string; // empty until the person gives a name
  accountId: string;        // the email; on the hosted site, the account in its sign-in service
  createdAt: string;
  workspaces: { name: string; slug: string; role: "owner" | "member" }[];
};
type PersonRuns = {
  id: string; name: string; accountId: string;
  runs: number; tokens: number; succeeded: number; avgMs: number;
};
type AdminWorkspace = {
  id: string; name: string; slug: string; createdAt: string;
  owners: string[];         // names
  people: number; agents: number; issues: number;
  activeAt: string | null;  // when an issue was last created or changed
};
```

## Your own server

By default people sign in with an email and a password, and there are no plans, payment or limits: this is how Domovoi
is installed on a server of one's own (`selfhost/README.md`). Only the hosted site domovoi.jourloy.com has a sign-in
service of its own, which is on when `AUTH_BACKEND_URL` is set; there the routes below, such as `/auth/login`,
`/auth/register` and `/me/password`, do not exist in the API.

The API itself stores the accounts (`backend/src/accounts.rs`), and a person's email is in `users.account_id`. An access
token is valid for 15 minutes, the session cookie `auth_refresh` for 30 days, and refreshing does not change it. The
admin is the first account, which the installer creates with the command `domovoi-api account <email>`; the same command
issues a new password in place of a forgotten one and ends all sessions.

| Route | Body | Response |
| --- | --- | --- |
| `POST /auth/login` | `{ email, password }` | `{ accessToken }` and the cookie; 400 if the email or password does not match |
| `POST /auth/register` | `{ email, password, invite }` | the same; `invite` is the token of a valid workspace invite, otherwise 404. If the email is taken, 409 |
| `POST /auth/refresh` | cookie | `{ accessToken }` |
| `POST /auth/logout` | cookie | 204, the access tokens of this session stop working |
| `PUT /me/password` | `{ current, password }` | 204, the person's other sessions are ended |
| `GET /admin/telemetry` | | `{ enabled, sent, report }`: `report` is yesterday's report in full, `sent` is the day of the last one sent |
| `PUT /admin/telemetry` | `{ enabled }` | 204 |
| `GET /admin/update` | | `{ version, known, latest, state, button, command }`, see "Updating your own server" |
| `POST /admin/update` | | 204, the update starts in a few seconds; 409 if it cannot be updated with the button |

A password is 10 to 200 characters. After 10 wrong attempts within 15 minutes, signing in with this email answers 429
until the end of the window.

`GET /me` also returns `selfHosted` (`false` only on the hosted site) and `api`. `api` is a number that tells the tray
app that the server is too old for it: the app updates by itself, your own server does not. Change `API` in
`backend/src/workspaces.rs` and in `desktop/src/domovoi.js` together, when a new app cannot work with an old server.

### Updating your own server

The server and the app connected to it do not update by themselves: a person decides. The site, the API, the bot and the
app share one version, `version` from `desktop/package.json`; your own server returns it in `GET /me` (`version`, `null`
on the hosted site).

- The API reads the number of the latest version from the file `version` of the latest GitHub release, at most once
  every 10 minutes and only when an admin has opened the site. `latest` is a version newer than the installed one, or
  `null`; `known: false` means it could not be learned.
- On `POST` the API puts a request into the shared folder `/updates`. The `updater` container sees it and runs
  `update.sh`: new images, a copy of the database, a restart. The API has no access to Docker. `state` is `idle`,
  `running` or `failed`; `button: false` means that the `updater` container is off, and then a person runs `command` by
  hand.
- An app signed in to your own server compares `version` with its own and offers to update to the server's version, not
  to the latest one. For this the GitHub release of each version keeps its installers and its own manifests
  (`latest.yml`, `latest-mac.yml`, `latest-linux.yml`):
  `https://github.com/Jourloy/Domovoi/releases/download/v{version}/…`, the latest ones at
  `https://github.com/Jourloy/Domovoi/releases/latest/download/…`. The download page of your own server reads the same
  manifests.

### Statistics of your own server

Once a day your own server sends a report for the past UTC day to `POST https://domovoi.jourloy.com/api/v1/telemetry`
(`backend/src/telemetry.rs`). The statistics are on unless they were turned off during installation (`TELEMETRY=off`) or
in the settings; the choice in the settings takes priority. A report for a day when the server was off is not sent.

```ts
type Report = {
  installation: string;   // a random UUID of the installation
  day: string;
  version: string;
  people: number; workspaces: number; agents: number; issues: number; storageBytes: number; // in all
  issuesCreated: number; issuesCompleted: number; comments: number;                         // over the day
  computers: Record<"macos" | "windows" | "linux" | "other", number>; // were online in the last two days
  runs: { agent: string; model: string; kind: string; runs: number; failed: number; tokens: number; minutes: number }[];
  features: Record<string, number>; // how many projects, videos, 3D models, deals and so on
};
```

The report contains only numbers and words from fixed lists. An agent with a different name and a model that does not
look like a known one go as `other`. A new field must not contain anything a person entered.

The server domovoi.jourloy.com accepts the report without signing in, checks it and does not store the sender's address.
The summary for 30 days is given to the admin by `GET /admin/servers`: `{ servers, models }`.

## Service routes

- `GET /healthz` returns `ok` without authorization.
- The body limit is 256 KiB, the request timeout is 60 seconds (except for the change stream).
- All API responses have `Cache-Control: no-store`, `Referrer-Policy: no-referrer`,
  `X-Robots-Tag: noindex`, `X-Content-Type-Options: nosniff`.

## Integrations

An outside service sends orders to a project, and an agent does them on the project's computer. How to make your own is in
[`docs/integrations.md`](integrations.md).

`SECRETS_KEY` is required: it encrypts the secret of an order until the order is closed. A project has one integration:
`{name, origin, agentId}`. `name` is up to 40 lowercase Latin letters, digits and hyphens, and it is the name of the
handler's folder in the app. `origin` is the address of the service without a path. `agentId` is an enabled agent of the app.

| Request | Who | What it does |
| --- | --- | --- |
| `GET /workspaces/{slug}/projects/{id}/integration` | owner | `{integration}`, `null` when none is connected |
| `POST` to the same path | owner | Accepts `{name, origin, agentId}`, connects or changes the settings, always with a new key: `{integration, token}`. The key is shown once. Open orders go to the new agent. When the project or the agent is off, 400 |
| `DELETE` to the same path | owner | Stops accepting and handing out orders. The ones that wait stay until the next connection |
| `POST /orders` | the service with the project key in Bearer | Accepts `{job, secret, title, minutes?}`: a UUID, a UUID, the title of the issue and the time for the work from 1 to 240 minutes (60). Returns `{identifier}`, and the previous one when the same `job` is repeated |
| `GET /workspaces/{slug}/orders` | the assigned agent | Up to 50 orders, oldest to newest: `{jobs: [{job, id, project, title, integration, minutes}]}` |
| `POST /workspaces/{slug}/orders/{job}/claim` | the assigned agent | Claims the order for `minutes` + 10 minutes and returns `{lease, secret, origin}` |
| `POST /workspaces/{slug}/orders/{job}/finish` | the assigned agent | Accepts `{lease, ok, tokens}`, completes or cancels the issue and erases the secret |

`GET /workspaces/{slug}/automation` gives the app `integrations`, the ids of the agents that have integrations in the projects
of this computer. Without them the app does not ask for orders.

Issues of orders are not in the usual lists for agents, and their status cannot be changed by hand. The app gives orders one
extra run on the computer and respects pauses, measurements, subscription limits and the number of runs per day. Time and
tokens count in the run history as work on the issue. When the computer has no handler, the order waits and the app shows
the reason.
