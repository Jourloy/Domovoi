# Statuses

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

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
