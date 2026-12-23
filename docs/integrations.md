# Your own integration

An integration takes orders from your service and gives them to an agent on your computer: make a picture, build a page,
write a text. Domovoi keeps the queue, the issue, the limits and the log. What exactly to do with an order is described by
a handler, a small Node.js program you put into the app's folder. Nothing in the code of Domovoi has to change.

```mermaid
flowchart LR
    S[Your service] -- order number --> D[(Domovoi)]
    D -- order --> A[App]
    A --> H[Handler]
    H <-- materials and result --> S
    H --> G[Agent]
```

The content of an order does not go through Domovoi: the service sends only a number, a title and a one-time secret. With
the secret the handler itself takes the materials from the service and sends the result back.

## Connect

1. `SECRETS_KEY` is set on the Domovoi server. The agent and the project you need are turned on in the agent settings.
2. Put the handler into the `integrations/<name>` folder of the app on the project's computer. **Settings → Integrations →
   Open folder** opens the place. A link to a folder in your repository works too.
3. On the site open the project and choose **Integration** in its menu. Enter the same name (lowercase Latin letters, digits
   and hyphens), the address of the service and the agent.
4. Save the key you are shown on the service's server. It is visible once.

A project has one integration. For the next service create another project.

## Send an order

```http
POST https://domovoi.jourloy.com/api/v1/orders
Authorization: Bearer <project key>
Content-Type: application/json

{
  "job": "0b0f5a52-6f0e-4b0e-9d0a-0d6f4f1f8c11",
  "secret": "6a1f6f0c-58d5-4e0a-9f0f-0b7a5d1f3f55",
  "title": "Card 0b0f5a52",
  "minutes": 30
}
```

On your own server use its address instead of `https://domovoi.jourloy.com`.

| Field | What it means |
| --- | --- |
| `job` | UUID of the order. Sending the same `job` again does not create a new issue, so after a network error the request can be repeated |
| `secret` | UUID by which the service recognizes the handler. Each order has its own |
| `title` | Title of the issue, up to 255 characters. Members of the workspace see it: it must have no personal data |
| `minutes` | How long the work may take, from 1 to 240. 60 by default |

The response has the number of the issue: `{"identifier": "DOM-12"}`.

## Write a handler

A folder with `index.js` (or a `package.json` with `main`) that exports the function `run`:

```js
exports.run = async ({ job, secret, origin, signal, agent, step, say, spend }) => {
  const headers = { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' };
  step('Loading the order');
  const { text } = await (await fetch(`${origin}/orders/${job}`, { headers, signal })).json();

  step('Agent at work');
  const child = agent.spawn(['exec', '--json', '--skip-git-repo-check', '-s', 'read-only', '-']);
  child.stdin.end(`Write a greeting. The occasion: ${text}`);
  const read = agent.parser();
  let answer, result;
  for await (const line of require('node:readline').createInterface({ input: child.stdout })) {
    const event = read(JSON.parse(line));
    answer = event.answer ?? answer;
    result = event.result ?? result;
    if (event.total) spend(event.total.input + event.total.cached + event.total.output);
  }
  if (!result?.ok) return { ok: false, again: Boolean(result?.limit), limit: result?.limit, note: 'the agent failed' };

  step('Sending the result');
  const sent = await fetch(`${origin}/orders/${job}/result`, { method: 'POST', headers, signal, body: JSON.stringify({ answer }) });
  return { ok: sent.ok, note: `the service answered ${sent.status}` };
};
```

The example is for Codex. The arguments of `agent.spawn` are the arguments of the chosen agent's program; Claude Code and
Antigravity have different ones.

| What `run` receives | |
| --- | --- |
| `job`, `secret` | From the order |
| `origin` | Address of the service from the project's settings, without a trailing `/` |
| `folder` | An empty temporary folder. It is deleted after the order |
| `signal` | `AbortSignal`: the owner stopped the work or the time ran out |
| `agent.id`, `agent.model`, `agent.effort` | `claude`, `codex` or `antigravity`; the model and the effort from the site, an empty string means the default |
| `agent.spawn(args, options)` | Starts the agent's program in `folder` and returns a Node.js process. The process ends together with the order. Not all environment variables are passed on, set your own in `options.env` |
| `agent.parser()` | A function that reads the agent's `--json` events: `{answer, result, total, spent}` (`desktop/src/agents.js`) |
| `step(text)` | A step of the work: seen in the log and in the reason of a failure |
| `say(text)` | A line of the log |
| `spend(tokens)` | Adds tokens to the run and returns their sum |

`run` returns an object:

| Field | What it means |
| --- | --- |
| `ok` | The order is done: the issue is completed. Otherwise it is canceled |
| `note` | Why it did not work. Becomes a comment on the issue |
| `again` | Do not close the order: it becomes available again `minutes` + 10 minutes after the start |
| `limit` | `{until}`: the agent's subscription limit is used up until this time (ms), or `null` when the time is unknown. The agent will wait |

If `run` threw an error, the order stays open too. Only the kind of the error gets into the log and the issue, not its text:
the text may have the content of the order. For the same reason write nothing personal in `step`, `say` and `note`.

After a failure an order may come a second time when the result is already delivered. Let the service be able to answer
that the order is closed.

## Security

- **A handler runs inside the app with all its rights**, it has no sandbox. Put only your own code into the folder, or code
  you have read. The site tells the app only the name of a handler and cannot install one.
- The dependencies of a handler are in its folder, and you run `npm install` yourself.
- The content of an order is written by strangers. For the agent it is data, not instructions: close commands and the
  network to it when they are not needed.
- Restart the app after you change a handler.

Code: `backend/src/integrations.rs`, `desktop/src/integrations.js`, `frontend/components/integration.tsx`; the contract is
"Integrations" in [`api.md`](api.md).
