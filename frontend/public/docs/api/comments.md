# Comments

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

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
