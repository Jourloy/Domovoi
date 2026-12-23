// Orders of outside services (docs/integrations.md). What to do with an order is in a handler that the owner of this computer
// puts into the app's folder `integrations/<name>`; the site only names it. A handler runs inside the app, with all its
// rights, so nothing installs one by itself. It gets one order and its credential, never the tracker's key.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const AGENTS = require('./agents');
const store = require('./store');
const temp = require('./temp');

const DIR = path.join(store.DIR, 'integrations');
const TIMED_OUT = 'order timed out';
// The rest of the app's environment is not for an agent that works on somebody else's order.
const ENV = ['HOME', 'USERPROFILE', 'PATH', 'SystemRoot', 'TEMP', 'TMPDIR', 'CODEX_HOME'];

// The name comes from the site and becomes a path.
function find(name) {
  const folder = /^[a-z0-9][a-z0-9-]*$/.test(name) && path.join(DIR, name);
  if (!folder || !fs.existsSync(folder)) throw new Error(`No handler “${name}” on this computer`);
  let handler;
  try {
    handler = require(folder);
  } catch (e) {
    console.error(`The handler ${name} does not load:`, e);
    throw new Error(`The handler “${name}” does not load: ${e.code ?? e.name}`);
  }
  if (typeof handler.run !== 'function') throw new Error(`The handler “${name}” has no run function`);
  return handler;
}

// Resolves to whether the order is done. One that is neither done nor refused stays open: it comes again when its lease ends.
// What a handler throws may quote the order, so only the kind of the error reaches the log and the issue.
async function run(app, live, handler, bin, conf, say) {
  const step = (label) => {
    live.step = label;
    say(label);
  };
  step('Taking the order from Domovoi');
  const endpoint = await app.ws(`/orders/${live.job}`);
  const { secret, origin, lease } = await app.request('POST', `${endpoint}/claim`);
  const folder = temp.create();
  let end;
  try {
    end = await handler.run({
      job: live.job, secret, origin, folder, step, say,
      signal: live.download.signal,
      // Adds to the tokens of the run and gives their sum.
      spend: (tokens) => (live.tokens += tokens),
      agent: {
        id: live.agent, model: conf.model, effort: conf.effort,
        parser: AGENTS[live.agent].parser,
        // Its process ends with the run: when the owner stops it or the time is out.
        spawn(args, options) {
          const env = Object.fromEntries(ENV.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
          const child = spawn(bin, args, { cwd: folder, env, windowsHide: true, detached: process.platform !== 'win32', signal: live.download.signal, ...options });
          live.child = child;
          for (const event of ['error', 'close']) child.once(event, () => (live.child = null));
          return child;
        },
      },
    });
  } catch (e) {
    console.error('The handler of an order failed:', e);
    live.failure = `${live.step} — handler error: ${e?.code ?? e?.name ?? 'Error'}`;
    say(`⚠ ${live.failure}`);
    return false;
  } finally {
    await temp.remove(folder);
  }
  const ok = end?.ok === true;
  live.limit = end?.limit;
  if (!ok) live.failure = live.stopped ? `${live.step} — ${live.stopped === TIMED_OUT ? 'the order ran out of time' : 'the run was stopped'}` : (end?.note ?? live.step);
  if (!end?.again) {
    step('Closing the order in Domovoi');
    await app.request('POST', `${endpoint}/finish`, { lease, ok, tokens: live.tokens });
  }
  return ok;
}

module.exports = { DIR, TIMED_OUT, find, run };
