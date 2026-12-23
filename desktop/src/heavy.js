// One queue for the heavy programs of all runs on this computer: game engines in batch mode, Blender, player builds
// (docs/heavy-queue.md). `domovoi heavy` in a run asks for a place here and runs the program itself, with the agent's
// rights: the app only says when. In order of asking; one that needs more places than are free holds back those behind it.
const { SLOT } = require('./capacity');
const { alive } = require('./temp');

const LOST_MS = 30_000; // no word from a `domovoi heavy` for this long: it was killed, its place is free
const runs = (e) => e.started !== null;

class Heavy {
  // slots: how many places there are now, read at each turn, as the site's settings change; minutes: how long a
  // program may run, told with its place; auto: the Capacity that sets the places instead, null while the owner does;
  // spare: how many bytes of memory may still be taken, Infinity while the owner does not keep any free.
  constructor(slots, now = Date.now, minutes = () => 60, auto = () => null, spare = () => Infinity) {
    this.auto = auto;
    this.spare = spare;
    this.lowMemory = false; // the next in line has its places and waits for memory
    this.slots = () => auto()?.slots ?? Math.max(1, slots() || 1);
    this.minutes = () => minutes() || 60;
    this.now = now;
    // { token, run, program, slots, exclusive, seen, since, started, places, limit }, in order of asking. slots: how many
    // places it asked for; places: the numbers of those it has, from 0, kept to the end; limit: the minutes it may run,
    // known once it is told of its place.
    this.list = [];
    this.lost = []; // those that ran and went quiet
  }

  take(run, { token, slots = 1, exclusive, program, limit, build, local }) {
    this.prune();
    let entry = this.find(run, token);
    if (!entry) {
      entry = { token, run, program: String(program), slots, exclusive: Boolean(exclusive), build, local, since: this.now(), started: null, places: [] };
      this.list.push(entry);
    }
    entry.seen = this.now();
    this.turn();
    if (runs(entry)) {
      entry.limit ??= Math.min(limit ?? Infinity, this.minutes());
      return { granted: true, minutes: this.minutes() };
    }
    return { granted: false, position: this.list.filter((e) => !runs(e)).indexOf(entry) + 1, running: this.running(), ...(this.conflict(entry) && { conflict: true }) };
  }

  conflict(entry) {
    return entry.build && this.list.some((e) => runs(e) && e.build === entry.build && e !== entry);
  }

  // false when it holds no place. One taken for lost that speaks again has been running all along, on a computer too busy to
  // say so or asleep: it counts again, or programs would pile up past the places.
  beat(run, token) {
    const entry = this.find(run, token);
    if (!entry) return false;
    entry.seen = this.now();
    if (this.lost.includes(entry)) {
      this.lost = this.lost.filter((e) => e !== entry);
      entry.places = []; // its numbers may be another's by now
      this.list.unshift(entry);
      this.turn();
    }
    return runs(entry);
  }

  done(run, token) {
    const entry = this.find(run, token);
    this.list = this.list.filter((e) => e !== entry);
    this.lost = this.lost.filter((e) => e !== entry);
    this.turn();
    return entry;
  }

  // The run is over: whatever it holds or waits for goes.
  release(run) {
    this.list = this.list.filter((e) => e.run !== run);
    this.lost = this.lost.filter((e) => e.run !== run);
    this.turn();
  }

  running() {
    return this.list.filter(runs).map((e) => ({ run: e.run, program: e.local ? 'a local program' : e.program, seconds: Math.round((this.now() - e.started) / 1000) }));
  }

  // Whether the run only waits in line: none of its programs runs now.
  idle(run) {
    this.prune();
    const own = this.list.filter((e) => e.run === run);
    return own.length > 0 && !own.some(runs);
  }

  snapshot(onComputer = false) {
    this.prune();
    const slots = this.slots();
    const auto = this.auto();
    const shown = (e) => {
      const { run, program, exclusive, since, started, places, limit, local } = e;
      // Only the tray window sees the names of personal programs and folders. The site gets the occupied slots.
      const names = local && !onComputer ? { run: 'Local', program: 'Heavy program' } : { run, program };
      return { ...names, ...(onComputer && local && { folder: local.folder }), ...(this.conflict(e) && { conflict: true }),
        exclusive, slots: runs(e) ? places.length : this.need(e, slots), since, started, places: places.toSorted((a, b) => a - b), limit };
    };
    return { slots, most: auto?.most ?? null, shortOf: auto?.shortOf ?? null, lowMemory: this.lowMemory && this.list.some((e) => !runs(e)), running: this.list.filter(runs).map(shown), waiting: this.list.filter((e) => !runs(e)).map(shown) };
  }

  find(run, token) {
    return [...this.list, ...this.lost].find((e) => e.run === run && e.token === token);
  }

  prune() {
    const now = this.now();
    // A sleeping computer can miss heartbeats. Personal commands have no run end to clear lost entries,
    // but the wrapper's own PID is available to check before giving its lock away.
    const quiet = (e) => now - e.seen > LOST_MS && !(e.local && alive(e.local.pid));
    this.lost.push(...this.list.filter((e) => !e.local && quiet(e) && runs(e)));
    this.list = this.list.filter((e) => !quiet(e));
  }

  // One that asks for more places than there are gets all of them.
  need(e, slots) {
    return e.exclusive ? slots : Math.min(e.slots, slots);
  }

  // Gives it as many places as it takes, the first free numbers.
  seat(e, size) {
    e.places.length = Math.min(e.places.length, size);
    const taken = new Set(this.list.flatMap((x) => x.places));
    for (let place = 0; e.places.length < size; place++) if (!taken.has(place)) e.places.push(place);
  }

  turn() {
    const slots = this.slots();
    const running = this.list.filter(runs);
    for (const e of running) {
      // A run whose programs load the computer for more than they asked for takes that much, with the first of them; for less,
      // it gives the rest back once that has lasted, as an engine takes its memory slowly.
      const own = running.filter((x) => x.run === e.run);
      const asked = own.reduce((n, x) => n + x.slots, 0);
      const auto = own[0] === e ? this.auto() : null;
      const change = auto ? Math.max(auto.taken(e.run) - asked, Math.min(0, auto.settled(e.run, Math.max(...own.map((x) => x.started))) - asked)) : 0;
      this.seat(e, e.exclusive ? slots : Math.min(Math.max(1, e.slots + change), slots));
    }
    let free = slots - running.reduce((n, e) => n + e.places.length, 0);
    this.lowMemory = false;
    for (const e of this.list) {
      if (runs(e)) continue;
      // Another checkout can use a free slot. Never pass a request for the whole computer.
      if (!e.exclusive && this.conflict(e)) continue;
      const need = this.need(e, slots);
      if (free < need) return;
      // The only program starts as long as memory has not run short: asking for all it may take could hold the queue for good.
      this.lowMemory = this.spare() < (free < slots ? need * SLOT.memory : 0);
      if (this.lowMemory) return;
      e.started = this.now();
      this.seat(e, need);
      free -= need;
    }
  }

  // The run's side of the queue, for the requests of its `domovoi heavy`; say writes into the run's log.
  // waited: for how long the run had nothing but programs in line, in ms.
  forRun(run, say) {
    let waited = 0;
    let from = null;
    // Those in line ask every two seconds, so a longer silence than LOST_MS is a killed one and not a wait.
    const count = () => {
      const now = this.now();
      if (from !== null && now - from <= LOST_MS) waited += now - from;
      from = this.idle(run) ? now : null;
    };
    return {
      waited: () => waited,
      take: (r) => {
        const answer = this.take(run, r);
        const entry = this.find(run, r.token);
        // A place can be given while another one ends: it is told at the next take.
        const told = entry.told;
        entry.told = answer.granted ? 'runs' : 'waits';
        if (!told && !answer.granted) say(`⏳ heavy: ${r.program} waits, ${answer.position} in line`);
        if (answer.granted && told !== 'runs') say(`▶ heavy: ${r.program}`);
        count();
        return answer;
      },
      beat: (r) => ({ held: this.beat(run, r.token) }),
      done: (r) => {
        const entry = this.done(run, r.token);
        if (entry && runs(entry)) say(`■ heavy: ${entry.program}, ${Math.round((this.now() - entry.started) / 60000)} min, code ${r.code}`);
        count();
        return {};
      },
    };
  }
}

module.exports = { Heavy, LOST_MS };
