// The page "Now" on the site: while somebody has it open, the site gets what this computer is doing every two seconds
// and answers with what the owner pressed there (docs/api.md, "A computer right now"). Nothing is sent otherwise.
const { setTimeout: sleep } = require('timers/promises');

const SEND_MS = 2000;
// The site's proxy takes 256 KB at a time.
const LINES = 12;
const LINE_LENGTH = 200;
const TITLE_LENGTH = 200;
const QUEUE = 50;

const cut = (s, n) => [...String(s ?? '')].slice(0, n).join('');
const seconds = (since, now) => Math.max(0, Math.round((now - since) / 1000));

// What the site is told. load: machine.load(); mine: agent → its user id on the site.
function state(snapshot, heavy, load, mine, projects, now = Date.now()) {
  const job = (j) => ({ id: j.id, title: cut(j.title, TITLE_LENGTH), agentId: mine[j.agent], kind: j.kind, projectId: j.projectId ?? projects[j.project]?.id ?? null });
  const program = (e) => ({ job: e.run, program: cut(e.program, 80), exclusive: e.exclusive, slots: e.slots, seconds: seconds(e.started ?? e.since, now), limit: e.limit ?? null });
  const ours = (j) => mine[j.agent];
  const queue = snapshot.queue.filter(ours);
  return {
    load: {
      cpu: load.cpu.percent,
      cores: load.cpu.cores,
      memoryUsed: Math.round(load.memory.used),
      memoryTotal: load.memory.total,
      swap: load.memory.swap === null ? null : Math.round(load.memory.swap),
      gpu: load.gpu?.percent ?? null,
    },
    heavy: { slots: heavy.slots, most: heavy.most, shortOf: heavy.shortOf, lowMemory: heavy.lowMemory, running: heavy.running.map(program), waiting: heavy.waiting.map(program) },
    running: snapshot.running.filter(ours).map((j) => ({
      ...job(j),
      seconds: seconds(j.started, now),
      waits: j.heavy === 'waits',
      stopping: Boolean(j.stopped),
      wrapUp: j.wrapUp ?? null,
      lines: j.lines.slice(-LINES).map((l) => cut(l, LINE_LENGTH)),
    })),
    queue: queue.slice(0, QUEUE).map((j) => ({ ...job(j), state: j.state })),
    queueTotal: queue.length,
    runsToday: snapshot.runsToday,
  };
}

// Returns what to call when the site asks: it sends until nobody watches or the site is out of reach, and the site then asks again.
function watcher(runner, load) {
  let pause = null; // ends the wait before the next sending; null while nothing is sent
  return async () => {
    if (pause) return pause.abort();
    try {
      for (;;) {
        pause = new AbortController();
        const { site } = runner;
        if (!site) return;
        const { signal } = pause;
        const now = state(runner.snapshot(), runner.heavy.snapshot(), await load(), runner.mine, runner.settings().projects);
        const { watched, commands } = await site.live(now);
        for (const { action, job } of commands) {
          if (action === 'stop') runner.stop(job);
          if (action === 'wrapUp') runner.wrapUp(job);
          if (action === 'start') runner.startNow(job).catch((e) => console.error(`Could not start ${job}:`, e));
        }
        if (!watched) return;
        // Asked while the last one was on its way: the next goes at once.
        if (!signal.aborted) await sleep(SEND_MS, null, { signal }).catch(() => {});
      }
    } catch {
      // The page asks again while it is open.
    } finally {
      pause = null;
    }
  };
}

module.exports = { state, watcher };
