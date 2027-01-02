# Integrations

A part of the [Domovoi API](/docs/api.md): who may call it, errors and the list of the other parts are there. Paths begin with `/api/v1`. A name in quotes, such as "Statuses", is another part or a heading in one.

An outside service sends orders to a project, and an agent does them on the project's computer. How to make your own is in
[`docs/integrations.md`](https://raw.githubusercontent.com/Jourloy/Domovoi/main/docs/integrations.md).

`SECRETS_KEY` is required: it encrypts the secret of an order until the order is closed. A project has one integration:
`{name, origin, agentId}`. `name` is up to 40 lowercase Latin letters, digits and hyphens, and it is the name of the
handler's folder in the app. `origin` is the address of the service without a path. `agentId` is an enabled agent of the app.

| Request | Who | What it does |
| --- | --- | --- |
| `GET /workspaces/{slug}/projects/{id}/integration` | owner | `{integration}`, `null` when none is connected |
| `POST` to the same path | owner | Accepts `{name, origin, agentId}`, connects or changes the settings, always with a new key: `{integration, token}`. The key is shown once. Open orders go to the new agent. When the project or the agent is off, 400 |
| `DELETE` to the same path | owner | Stops accepting and handing out orders. The ones that wait stay until the next connection |
| `POST /orders` | the service with the project key in Bearer | Accepts `{job, secret, title, minutes?}`: a UUID, a UUID, the title of the issue and the time for the work from 1 to 240 minutes (60). Returns `{identifier}`, and the previous one when the same `job` is repeated |
| `GET /workspaces/{slug}/orders` | the assigned agent | Up to 50 orders, oldest to newest: `{jobs: [{job, id, project, title, integration, minutes}]}` |
| `POST /workspaces/{slug}/orders/{job}/claim` | the assigned agent | Claims the order for `minutes` + 10 minutes and returns `{lease, secret, origin}` |
| `POST /workspaces/{slug}/orders/{job}/finish` | the assigned agent | Accepts `{lease, ok, tokens}`, completes or cancels the issue and erases the secret |

`GET /workspaces/{slug}/automation` gives the app `integrations`, the ids of the agents that have integrations in the projects
of this computer. Without them the app does not ask for orders.

Issues of orders are not in the usual lists for agents, and their status cannot be changed by hand. The app gives orders one
extra run on the computer and respects pauses, measurements, subscription limits and the number of runs per day. Time and
tokens count in the run history as work on the issue. When the computer has no handler, the order waits and the app shows
the reason.
