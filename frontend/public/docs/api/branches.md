# Branches

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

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
