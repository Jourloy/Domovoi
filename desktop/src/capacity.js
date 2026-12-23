// How many heavy slots this computer has right now, when the owner leaves it to the load (docs/heavy-queue.md, "Slots by
// load"). The hardware sets the most there can be; what everything but our heavy programs takes is counted off.
const os = require('os');
const machine = require('./machine');

const GB = 1024 ** 3;
const SLOT = { cores: 4, memory: 6 * GB }; // what one slot stands for, as prompts/system.md tells agents
const SYSTEM = 4 * GB; // the system's own share of the memory
const MOST = 8;
const GPU_SPARE = 40; // percent of the graphics card a desktop with a browser and a video takes anyway
const READ_MS = 15_000;
const FALL = 2; // readings in a row with less room before there are fewer slots: half a minute
const RISE = 8; // and with more room before there are more: two minutes

const most = (cores, total) => Math.max(1, Math.min(MOST, Math.floor(cores / SLOT.cores), Math.floor((total - SYSTEM) / SLOT.memory)));

// others: what is taken by everything but our heavy programs, { memory, cores, gpu: percent or null }. The processor and
// the card are shared, so a slot goes once others took all of its share; memory is not, so it goes once they took half.
function room({ cores, total, others }) {
  const all = most(cores, total);
  const left = {
    memory: Math.round((total - others.memory) / SLOT.memory),
    cpu: Math.ceil((cores - others.cores) / SLOT.cores),
    gpu: others.gpu === null ? all : Math.ceil((all * (100 - others.gpu)) / (100 - GPU_SPARE)),
  };
  const [what, fit] = Object.entries(left).reduce((a, b) => (b[1] < a[1] ? b : a));
  const slots = Math.min(all, Math.max(1, fit)); // never none: the queue would stand still for good
  return { slots, shortOf: slots < all ? what : null };
}

// The processes under each root (a run's agent) with the root itself: pid → run.
function owners(processes, roots) {
  const children = Map.groupBy(processes, (p) => p.parent);
  const own = new Map();
  for (const [run, root] of roots) {
    const next = [root];
    for (let pid; (pid = next.pop()); ) {
      if (own.has(pid)) continue;
      own.set(pid, run);
      next.push(...(children.get(pid) ?? []).map((p) => p.pid));
    }
  }
  return own;
}

class Capacity {
  constructor(read = machine, now = Date.now, hardware = { cores: os.cpus().length, total: os.totalmem() }) {
    Object.assign(this, { read, now, hardware, most: most(hardware.cores, hardware.total) });
    this.reset();
  }

  reset() {
    this.slots = 1; // until the first reading
    this.shortOf = null;
    this.readings = []; // the last ones of room()
    this.before = { at: 0, cpu: new Map(), gpu: new Map() }; // what each process had used by the last reading
    this.gpu = null; // of other programs, as last known
    this.loads = []; // the last ones: { at, runs: run → slots its programs really take }
  }

  // How many slots the heavy programs of a run have really taken, over the last two readings.
  taken(run) {
    return this.loads.length < FALL ? 0 : Math.min(...this.loads.slice(-FALL).map((l) => l.runs.get(run) ?? 0));
  }

  // The most they have taken over the last two minutes, all of them after `since`; Infinity while that is not known.
  settled(run, since) {
    if (this.loads.length < RISE || this.loads[0].at < since) return Infinity;
    return Math.max(...this.loads.map((l) => l.runs.get(run) ?? Infinity));
  }

  // roots: run with heavy programs → the pid of its agent.
  async look(roots) {
    const [processes, memory, card, times] = await Promise.all([this.read.processes(), this.read.memory(), this.read.gpu(), this.read.gpuTimes()]);
    const at = this.now();
    const own = owners(processes, roots);
    const runs = new Map([...roots.keys()].map((run) => [run, { cores: 0, memory: 0 }]));
    const others = { memory: memory.used, cores: 0 };
    for (const p of processes) {
      // A process that is new lives shorter than the time between readings, such as a compiler's: its own life is its measure.
      const was = this.before.cpu.get(p.pid);
      const cores = was <= p.cpu ? (p.cpu - was) / (at - this.before.at) : p.cpu / Math.max(p.age, 1000);
      const of = runs.get(own.get(p.pid)) ?? others;
      of.cores += cores;
      if (of === others) continue;
      of.memory += p.memory;
      others.memory -= p.memory;
    }
    others.gpu = this.gpu = this.othersGpu(card, times, own, roots.size > 0);
    this.before = { at, cpu: new Map(processes.map((p) => [p.pid, p.cpu])), gpu: times };
    const slots = ({ cores, memory: bytes }) => Math.round(Math.max(cores / SLOT.cores, bytes / SLOT.memory));
    // An agent missing from the list was not measured: the system did not answer in time.
    const seen = [...runs].filter(([run]) => processes.some((p) => p.pid === roots.get(run)));
    this.loads = [...this.loads, { at, runs: new Map(seen.map(([run, load]) => [run, slots(load)])) }].slice(-RISE);
    this.settle(room({ ...this.hardware, others }));
  }

  // The card's load without the part of our programs, where the system tells it by process. Elsewhere it is known only while
  // none of them runs, and stays as it was then.
  othersGpu(card, times, own, busy) {
    if (!card) return null;
    if (!busy) return card.percent;
    let all = 0;
    let ours = 0;
    for (const [pid, time] of times) {
      const spent = Math.max(0, time - (this.before.gpu.get(pid) ?? 0));
      all += spent;
      if (own.has(pid)) ours += spent;
    }
    return all ? card.percent * (1 - ours / all) : this.gpu;
  }

  // Fewer slots soon, more only when the room has lasted: a program that starts or pauses for a moment changes nothing.
  settle(reading) {
    const first = !this.readings.length;
    this.readings = [...this.readings, reading].slice(-RISE);
    const high = this.readings.slice(-FALL).reduce((a, b) => (b.slots > a.slots ? b : a));
    const low = this.readings.reduce((a, b) => (b.slots < a.slots ? b : a));
    if (first || high.slots < this.slots) Object.assign(this, high);
    else if (low.slots > this.slots && this.readings.length === RISE) Object.assign(this, low);
  }
}

module.exports = { Capacity, most, room, READ_MS, SLOT };
