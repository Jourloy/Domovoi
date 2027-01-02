# Releases

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

A release is one commit that the workspace's computers build and ship, each for its own system. How to set up a project
is described in [`releases.md`](https://raw.githubusercontent.com/Jourloy/Domovoi/main/docs/releases.md).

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
