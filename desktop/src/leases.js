// Which issues this computer holds on the site while its agents work on them, so that two computers never do the same work, and
// the marks of what has been done, which computers learn from one another (docs/api.md, "Leases of issues").
const KEEP_MS = 60_000;
// Without an answer from the site the agent is stopped this long before the lease runs out and another computer may start.
const MARGIN_MS = 3 * 60_000;

// What does not need the files and the conversation of the work before it, nor what the issue requires of a computer.
const ANYWHERE = ['check', 'groom', 'council', 'summary', 'analysis', 'article', 'deal'];

// DOM-12, DOM-12#2 for a part of a 3D model; the criteria of an evaluation, DOM-12#e3, are held together.
const keyOf = (id) => id.replace(/#e\d+$/, '#e');
const lease = (key) => {
  const [issue, part = ''] = key.split('#');
  return { issue, part };
};

// Takes over what other computers have done. Only news counts: what this one has changed since stays.
function learn(state, marks) {
  for (const [issue, found] of Object.entries(marks)) {
    const known = (state.marks[issue] ??= {});
    for (const [name, value] of Object.entries(found)) {
      if (known[name] === value) continue;
      known[name] = value;
      const [what, of] = name.split(/[:#]/);
      if (what === 'council') {
        const done = (state.council[issue]?.done ?? []).filter((a) => a !== of);
        if (value) done.push(of);
        if (done.length) state.council[issue] = { done };
        else delete state.council[issue];
      }
      if (what === 'groom' && !state.groomed.includes(issue)) state.groomed.push(issue);
      if (what === 'stage') state.videos[of ? `${issue}#${of}` : issue] = value;
      if (what === 'givenUp' && value) state.givenUp[issue] = value;
      if (what === 'givenUp' && !value) delete state.givenUp[issue];
      if (what === 'work') delete state.retry[issue];
      // Another computer has failed on them twice: they wait for a newer one here too.
      if (what === 'unanswered' && state.pending[issue]?.comments.every((c) => c.agent !== of || Date.parse(c.at) <= Date.parse(value))) {
        (state.pending[issue].givenUp ??= []).push(of);
      }
      if (what === 'answered' && state.pending[issue]) {
        const left = state.pending[issue].comments.filter((c) => !(c.agent === of && Date.parse(c.at) <= Date.parse(value)));
        if (left.length) state.pending[issue].comments = left;
        else delete state.pending[issue];
      }
    }
  }
}

class Leases {
  // lost: called with the id of a run that has to stop; refused: when another computer has been first, so the queue is old.
  constructor(runner, lost, refused) {
    this.runner = runner;
    this.lost = lost;
    this.refused = refused;
    this.on = false; // the site has leases: an older one does not
    this.readAt = null; // the site's time of what the queue is made from
    this.others = new Map(); // key → the name of the computer that works on it
    this.unfinished = {}; // issue → the status its work was taken from by a computer that is away now
    this.homes = {}; // issue → the id of the computer its work is on, when it is another one
    this.lacks = {}; // issue → what it requires and this computer does not have: a system, tags
    this.told = new Map(); // key → when the queue was last found old because of it
    this.held = new Map(); // key → { site, runs: ids of runs, until }
    this.last = Promise.resolve();
    setInterval(() => this.keep(), KEEP_MS).unref();
  }

  // One request at a time: an issue given back must not be prolonged by a request sent before that.
  next(work) {
    const done = this.last.then(work);
    this.last = done.catch(() => {});
    return done;
  }

  // Before the queue is made: who works on what, and what is done.
  read(site) {
    return this.next(async () => {
      await this.send(site);
      const found = await site.leases();
      this.on = Boolean(found);
      this.readAt = found?.now ?? null;
      this.others = new Map((found?.leases ?? []).map((l) => [l.part ? `${l.issue}#${l.part}` : l.issue, l.computer]));
      this.homes = found?.homes ?? {};
      this.unfinished = found?.unfinished ?? {};
      this.lacks = found?.lacks ?? {};
      if (found?.order) this.runner.state.queueOrder = found.order; // null: nobody has set it since computers share it
      learn(this.runner.state, found?.marks ?? {});
    });
  }

  elsewhere(id) {
    return this.others.get(keyOf(id)) ?? '';
  }

  // The other computer that has the work the job goes on from: commits, a conversation.
  home(job) {
    return ANYWHERE.includes(job.kind) ? '' : (this.homes[job.id.split('#')[0]] ?? '');
  }

  // What keeps the job from this computer: "Windows, Unreal 5.9".
  lacking(job) {
    return ANYWHERE.includes(job.kind) ? '' : (this.lacks[job.id.split('#')[0]] ?? []).join(', ');
  }

  // Resolves to whether this computer may start the run. begins: it leaves work to go on from; moves: the owner has chosen this
  // computer although the work is on another; home: what another needs to go on with it, { saved, unfinished } (Runner.homeOf). 404: the issue is gone or not for this computer any more.
  async take(site, id, { begins = false, moves = false, home } = {}) {
    if (!this.on) return true;
    const key = keyOf(id);
    const held = this.held.get(key) ?? { site, home: this.runner.state.site, runs: new Set(), until: 0 };
    this.held.set(key, held);
    held.runs.add(id);
    try {
      await this.next(async () => {
        const asked = Date.now();
        const { seconds } = await site.takeLease({ ...lease(key), readAt: this.readAt, begins, moves, home });
        if (home) delete this.runner.state.left[key]; // older
        Object.assign(held, { seconds, until: asked + seconds * 1000 });
      });
      return true;
    } catch (e) {
      held.runs.delete(id);
      if (!held.runs.size) this.held.delete(key);
      if (e.status !== 409 && e.status !== 404) throw e;
      if (e.status === 409) {
        this.others.set(key, 'another computer');
        // Read again, but not over and over for the same issue.
        if (Date.now() - (this.told.get(key) ?? 0) > KEEP_MS) this.refused();
        this.told.set(key, Date.now());
      }
      return false;
    }
  }

  // The criteria of an evaluation are runs of their own, but the scores of all are on one computer: it keeps the issue from the
  // first of them until the report is out, and give() with the same key ends that.
  hold(id) {
    this.held.get(keyOf(id))?.runs.add(keyOf(id));
  }

  // What another computer needs has changed during the run.
  tell(id, home) {
    const held = this.held.get(keyOf(id));
    if (held) this.next(() => held.site.takeLease({ ...lease(keyOf(id)), readAt: this.readAt, begins: true, moves: false, home })).catch(() => {}); // the end of the run tells it again
  }

  // Prolongs what is held. Another computer has what the site does not prolong.
  keep() {
    return this.next(async () => {
      const now = Date.now();
      // An evaluation begun in another workspace.
      for (const [key, h] of this.held) if (h.home !== this.runner.state.site && h.runs.delete(key) && !h.runs.size) this.held.delete(key);
      for (const site of new Set([...this.held.values()].map((h) => h.site))) {
        const mine = [...this.held].filter(([, h]) => h.site === site && h.until);
        if (!mine.length) continue;
        const kept = await site.keepLeases(mine.map(([key]) => lease(key))).catch(() => null);
        for (const [key, h] of mine) {
          const { issue, part } = lease(key);
          if (kept?.some((k) => k.issue === issue && k.part === part)) h.until = now + h.seconds * 1000;
          else if (kept || now > h.until - MARGIN_MS) for (const id of h.runs) this.lost(id);
        }
      }
    });
  }

  // The run has ended. marks: what it has done; they and home wait in the state while the site is away.
  give(id, marks = {}, home) {
    const { state } = this.runner;
    const key = keyOf(id);
    const held = this.held.get(key);
    if (!held) return;
    held.runs.delete(id);
    if (!held.runs.size) this.held.delete(key);
    if (held.home !== state.site) return; // signed in to another workspace since: the lease runs out by itself
    state.given[key] = { ...state.given[key], ...marks };
    if (home) state.left[key] = home;
    Object.assign((state.marks[lease(key).issue] ??= {}), marks);
    this.runner.save();
    this.next(() => this.send(held.site)).catch(() => {}); // the next check sends it again
  }

  async send(site) {
    const { state } = this.runner;
    for (const [key, marks] of Object.entries(state.given)) {
      if (this.held.has(key)) continue; // taken again since: goes when that run ends
      const stopped = [...this.runner.stopped].some((id) => keyOf(id) === key); // by hand a moment ago: others wait too
      await site.giveLease({ ...lease(key), marks, home: state.left[key], stopped }).catch((e) => {
        if (e.status !== 409 && e.status !== 404) throw e; // another computer has the issue now, or it is deleted
      });
      if (state.given[key] === marks) {
        delete state.given[key];
        delete state.left[key];
      }
      this.runner.save();
    }
  }
}

module.exports = { Leases, learn };
