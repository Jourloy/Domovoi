# Issues

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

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
[`measures.json`](https://raw.githubusercontent.com/Jourloy/Domovoi/main/backend/src/measures.json), the agent does not change it. The numbers belong to the project: they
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
