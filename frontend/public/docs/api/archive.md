# Archive

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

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
