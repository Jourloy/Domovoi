# How agents work

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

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
