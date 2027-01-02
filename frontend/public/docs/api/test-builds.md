# Test builds

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

A build for a person to try: one computer of the workspace makes it, and its app hands the result to the others over the
local network. How to set up a project is described in [`test-builds.md`](https://raw.githubusercontent.com/Jourloy/Domovoi/main/docs/test-builds.md).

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
