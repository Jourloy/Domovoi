# Deals

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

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
