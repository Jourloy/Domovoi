const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { after, beforeEach, mock, test } = require('node:test');
const { once } = require('node:events');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-leases-'));
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? { app: { getPath: () => dir, getVersion: () => '0.0.0' }, safeStorage: {} } : load(name, ...rest));
const { Runner } = require('../src/runner');
const { DomovoiApp } = require('../src/domovoi');
const store = require('../src/store');
const { claude } = require('../src/agents');
after(() => fs.rmSync(dir, { recursive: true }));

const MINUTE = 60_000;
const status = (code) => Object.assign(new Error(`Domovoi answered ${code}`), { status: code });
const step = (kind, from, extra) => ({ kind, agent: 'claude', from, to: 'In Review', members: [], progress: '', progressId: null, ...extra });
const issue = { identifier: 'DOM-1', title: 'Pig', updatedAt: '2026-01-01T10:00:00Z', project: { name: 'Farm' }, state: { name: 'Todo' }, light: false };

beforeEach(() => {
  mock.restoreAll();
  mock.method(store, 'loadSettings', () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' }));
});

// The site as backend/src/leases.rs has it, with a clock of its own. `away`: it is out of reach.
function server() {
  const db = { rows: new Map(), marks: {}, now: 1000, away: false, issues: [{ ...issue }], comments: [], log: [] };
  db.client = (computer) => {
    const answer = (work) => async (...args) => {
      if (db.away) throw new TypeError('fetch failed');
      return work(...args);
    };
    const key = ({ issue: id, part }) => `${id}#${part}`;
    return {
      leases: answer(() => ({
        now: db.now++,
        leases: [...db.rows].filter(([, r]) => r.computer !== computer && r.until > db.now).map(([k, r]) => ({ issue: k.split('#')[0], part: k.split('#')[1], computer: r.computer })),
        marks: structuredClone(db.marks),
      })),
      takeLease: answer((input) => {
        const row = db.rows.get(key(input));
        if (row && row.computer !== computer && row.until >= Math.min(input.readAt, db.now)) throw status(409);
        db.rows.set(key(input), { computer, until: db.now + 900 });
        db.log.push(`${computer} takes ${key(input)}`);
        return { seconds: 900 };
      }),
      keepLeases: answer((list) => list.filter((l) => {
        const row = db.rows.get(key(l));
        if (row?.computer === computer) return (row.until = db.now + 900);
      })),
      giveLease: answer((input) => {
        const row = db.rows.get(key(input));
        if (row?.computer !== computer) throw status(409);
        row.until = db.now++;
        Object.assign((db.marks[input.issue] ??= {}), input.marks);
        db.log.push(`${computer} gives ${key(input)}`);
      }),
      issues: answer(() => structuredClone(db.issues)),
      comments: answer(() => db.comments),
      staged: async () => [], analysisQueue: async () => [], stageOf: async () => ({}), assign: async () => {}, dropQuestion: async () => {},
    };
  };
  return db;
}

function computer(db, name, steps = [step('work', 'Todo')]) {
  const site = db.client(name);
  const conf = { paths: { Farm: steps }, projects: { Farm: { enabled: true, id: 'farm', folder: dir } }, agents: { claude: {}, codex: {} }, maxParallel: 5 };
  const r = Object.assign(new Runner(path.join(__dirname, '../prompts')), {
    site, mine: { claude: 'c', codex: 'x' }, settings: () => conf, readWork: async () => {}, tracker: async () => ({ app: site, viewerId: 'c' }),
    save() {}, report() {}, sendRuns() {}, follow() {}, soon() {}, ready: () => true,
  });
  r.shipping.sync = async () => {};
  return r;
}
const sleeps = () => mock.method(claude, 'command', () => ({ bin: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'] }));
const works = () => mock.method(claude, 'command', () => ({ bin: process.execPath, args: ['-e', 'console.log(JSON.stringify({ type: "result", is_error: false }))'] }));
const settled = (r) => r.leases.next(() => {});
const started = async (r, id = 'DOM-1') => {
  while (!r.running.get(id)?.child) await new Promise((resolve) => setTimeout(resolve, 5));
};
const ended = async (r) => {
  if (r.running.size) await once(r, 'idle');
  await settled(r);
};

test('two computers with one project work on an issue only one after the other', async () => {
  const db = server();
  const [mac, pc] = [computer(db, 'Mac'), computer(db, 'PC')];
  sleeps();
  await mac.tick();
  await started(mac);
  await pc.tick();
  assert.equal(pc.running.size, 0);
  assert.deepEqual(pc.queued().map((j) => [j.state, j.elsewhere]), [['elsewhere', 'Mac']]);
  await pc.startNow('DOM-1');
  assert.equal(pc.running.size, 0, 'not by hand either');
  mac.stop('DOM-1');
  await ended(mac);
  works();
  await pc.tick();
  assert.equal(pc.running.size, 1);
  await ended(pc);
  assert.deepEqual(db.log, ['Mac takes DOM-1#', 'Mac gives DOM-1#', 'PC takes DOM-1#', 'PC gives DOM-1#']);
});

test('a queue made before another computer finished the issue starts nothing', async () => {
  const db = server();
  const [mac, pc] = [computer(db, 'Mac'), computer(db, 'PC')];
  let refused = 0;
  pc.soon = () => refused++;
  works();
  // The Mac does the whole issue while the PC is still making its queue.
  const { issues } = pc.site;
  pc.site.issues = async (...args) => {
    const list = await issues(...args);
    await mac.tick();
    await ended(mac);
    return list;
  };
  await pc.tick();
  assert.equal(pc.running.size, 0);
  assert.equal(refused, 1, 'it reads the site again');
  pc.site.issues = async () => [];
  await pc.tick();
  assert.deepEqual(pc.queue, []);
});

test('a council goes on at another computer from the votes given', async () => {
  const db = server();
  const steps = [step('council', 'Todo', { members: ['claude', 'codex'] })];
  const [mac, pc] = [computer(db, 'Mac', steps), computer(db, 'PC', steps)];
  works();
  await mac.tick();
  await ended(mac);
  assert.deepEqual(db.marks['DOM-1'], { 'council:claude': 'done' });
  pc.holds = () => true;
  await pc.tick();
  assert.deepEqual(pc.queue.map((j) => [j.kind, j.agent]), [['council', 'codex']]);
  // The summary ends the council: when the issue comes back, all vote again.
  db.marks['DOM-1'] = { 'council:claude': '' };
  await pc.tick();
  assert.deepEqual(pc.queue.map((j) => j.agent), ['claude']);
});

test('a comment is answered by one computer, whichever reads it later', async () => {
  const db = server();
  db.issues = [];
  const comment = { id: 'k', body: 'Pink, please', createdAt: '2030-01-01T10:00:00Z', user: {}, mentions: [{ id: 'c' }], issue };
  db.comments = [comment];
  const [mac, pc] = [computer(db, 'Mac'), computer(db, 'PC')];
  pc.holds = () => true;
  await pc.tick();
  assert.deepEqual(pc.queue.map((j) => j.kind), ['comment']);
  works();
  await mac.tick();
  db.comments = [];
  await ended(mac);
  assert.deepEqual(db.marks['DOM-1'], { 'answered:claude': comment.createdAt });
  await pc.tick();
  assert.deepEqual([pc.queue, pc.state.pending], [[], {}]);
  const late = computer(db, 'Laptop');
  late.holds = () => true;
  db.comments = [comment, { ...comment, id: 'n', body: 'Bigger', createdAt: '2030-01-01T11:00:00Z' }];
  await late.tick();
  assert.deepEqual(late.queue[0].comments.map((c) => c.body), ['Bigger']);
});

test('the owner starting something again is not undone by what is already known', async () => {
  const db = server();
  const r = computer(db, 'Mac');
  r.holds = () => true;
  db.marks = { 'DOM-1': { 'stage#1': 't1', givenUp: issue.updatedAt } };
  await r.tick();
  assert.deepEqual([r.state.videos, r.queue], [{ 'DOM-1#1': 't1' }, []]);
  delete r.state.videos['DOM-1#1']; // a reply to the part's agent
  db.marks['DOM-1'].givenUp = ''; // started again somewhere
  await r.tick();
  assert.deepEqual([r.state.videos, r.queue.map((j) => j.kind)], [{}, ['work']]);
});

test('without the site the agent is stopped before the issue can go to another computer, and goes on later', async (t) => {
  const db = server();
  const r = computer(db, 'Mac');
  sleeps();
  await r.tick();
  await started(r);
  const start = Date.now();
  const later = t.mock.method(Date, 'now', () => start + 11 * MINUTE);
  db.away = true;
  await r.leases.keep();
  assert.ok(!r.running.get('DOM-1').stopped, 'the site may be back in time');
  db.away = false;
  await r.leases.keep();
  db.away = true;
  later.mock.mockImplementation(() => start + 22 * MINUTE);
  await r.leases.keep();
  assert.ok(!r.running.get('DOM-1').stopped, 'it was prolonged since');
  later.mock.mockImplementation(() => start + 24 * MINUTE);
  await r.leases.keep();
  assert.match(r.running.get('DOM-1').stopped, /no longer keeps/);
  await once(r, 'idle');
  await settled(r);
  assert.ok(r.state.retry['DOM-1'] && !Object.keys(r.state.failed).length, 'neither done nor failed');
  assert.deepEqual(Object.keys(r.state.given), ['DOM-1'], 'the site hears of it later');

  // Nobody has taken it: this computer goes on.
  db.away = false;
  db.issues = [];
  await r.tick();
  assert.deepEqual(r.state.given, {});
  assert.equal(r.running.size, 1);
  await started(r);

  // Another one has, and finishes it: there is nothing to go on with.
  db.rows.set('DOM-1#', { computer: 'PC', until: db.now + 900 });
  await r.leases.keep();
  await ended(r);
  assert.ok(r.state.retry['DOM-1']);
  await r.tick();
  assert.deepEqual([r.running.size, r.queued()[0].state], [0, 'elsewhere']);
  db.marks['DOM-1'] = { work: '2026-01-02T00:00:00Z' };
  db.rows.get('DOM-1#').until = 0;
  await r.tick();
  assert.deepEqual([r.queue, r.state.retry], [[], {}]);
});

test('the criteria of an evaluation hold the issue together', async () => {
  const db = server();
  const { leases } = computer(db, 'Mac');
  await leases.read(db.client('Mac'));
  const site = db.client('Mac');
  assert.deepEqual(await Promise.all(['DOM-1#e1', 'DOM-1#e2'].map((id) => leases.take(site, id))), [true, true]);
  leases.give('DOM-1#e1');
  await leases.next(() => {});
  assert.ok(!db.log.some((l) => l.includes('gives')));
  leases.give('DOM-1#e2');
  await leases.next(() => {});
  assert.equal(db.log.at(-1), 'Mac gives DOM-1#e');
});

test('an older site has no leases, and work goes on without them', async () => {
  const db = server();
  const r = computer(db, 'Mac');
  const old = Object.assign(new DomovoiApp('http://site', 'key'), { slug: 'ws', request: async () => { throw status(404); } });
  r.site.leases = () => old.leases();
  works();
  await r.tick();
  assert.equal(r.running.size, 1);
  await ended(r);
  assert.deepEqual(db.log, []);
});
