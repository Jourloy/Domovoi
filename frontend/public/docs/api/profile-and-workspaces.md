# Profile and workspaces

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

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
