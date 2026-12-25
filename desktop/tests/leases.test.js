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
const commits = require('../src/commits');
const { execFileSync } = require('node:child_process');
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
  const db = { rows: new Map(), marks: {}, homes: {}, left: {}, silent: '', lacks: {}, order: null, now: 1000, away: false, issues: [{ ...issue }], comments: [], log: [] };
  db.client = (computer) => {
    const answer = (work) => async (...args) => {
      if (db.away) throw new TypeError('fetch failed');
      return work(...args);
    };
    const key = ({ issue: id, part }) => `${id}#${part}`;
    const keeps = (id) => !(db.left[id]?.saved && (!db.left[id].unfinished || db.homes[id] === db.silent));
    return {
      leases: answer(() => ({
        now: db.now++,
        order: db.order,
        lacks: db.lacks[computer] ?? {},
        leases: [...db.rows].filter(([, r]) => r.computer !== computer && r.until > db.now).map(([k, r]) => ({ issue: k.split('#')[0], part: k.split('#')[1], computer: r.computer })),
        marks: structuredClone(db.marks),
        homes: Object.fromEntries(Object.entries(db.homes).filter(([id, c]) => c !== computer && keeps(id))),
        unfinished: Object.fromEntries(Object.keys(db.left).filter((id) => db.homes[id] !== computer && !keeps(id) && db.left[id].unfinished).map((id) => [id, db.left[id].unfinished])),
      })),
      takeLease: answer((input) => {
        const row = db.rows.get(key(input));
        const home = db.homes[input.issue] ?? computer;
        if (input.begins && home !== computer && !input.moves && keeps(input.issue)) throw status(409);
        if (row && row.computer !== computer && row.until >= Math.min(input.readAt, db.now)) throw status(409);
        if (input.begins) db.homes[input.issue] = computer;
        if (input.home) db.left[input.issue] = input.home;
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
        row.until = db.now++ + (input.stopped ? 60 : 0);
        Object.assign((db.marks[input.issue] ??= {}), input.marks);
        if (input.home) db.left[input.issue] = input.home;
        db.log.push(`${computer} gives ${key(input)}`);
      }),
      reorder: answer((order) => void (db.order = order)),
      issues: answer((_, states) => structuredClone(db.issues.filter((i) => states.includes(i.state.name)))),
      issue: answer((id) => structuredClone(db.issues.find((i) => i.identifier === id))),
      queued: (i) => i,
      comments: answer(() => db.comments),
      staged: async () => [], analysisQueue: async () => [], stageOf: async () => ({}), rules: async () => '', assign: async () => {}, dropQuestion: async () => {},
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
  r.refresh = () => r.tick(); // one check, without the next ones the app plans after it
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

test('an issue is worked on only where there is what it requires', async () => {
  const db = server();
  const [mac, pc] = [computer(db, 'Mac'), computer(db, 'PC')];
  db.lacks.Mac = { 'DOM-1': ['Windows', 'Unreal 5.9'] };
  works();
  await mac.tick();
  assert.deepEqual(mac.queued().map((j) => [j.state, j.lacks]), [['unfit', 'Windows, Unreal 5.9']]);
  await mac.startNow('DOM-1');
  assert.deepEqual([mac.running.size, db.log], [0, []], 'not by hand either');
  for (const [kind, lacks] of [['groom', ''], ['check', ''], ['evaluation', 'Windows, Unreal 5.9'], ['comment', 'Windows, Unreal 5.9']]) {
    assert.equal(mac.leases.lacking({ kind, id: 'DOM-1#e1' }), lacks, kind);
  }
  await pc.tick();
  await ended(pc);
  assert.deepEqual(db.log, ['PC takes DOM-1#', 'PC gives DOM-1#']);
});

test('two computers with one project work on an issue only one after the other', async () => {
  const db = server();
  const [mac, pc] = [computer(db, 'Mac'), computer(db, 'PC')];
  sleeps();
  await mac.tick();
  await started(mac);
  await pc.tick();
  assert.equal(pc.running.size, 0);
  assert.deepEqual(pc.queued(), [], 'it has left the queue');
  await pc.startNow('DOM-1');
  assert.equal(pc.running.size, 0, 'not by hand either');
  mac.stop('DOM-1');
  await ended(mac);
  await pc.tick();
  assert.deepEqual([pc.running.size, pc.queued()], [0, []], 'the owner has a minute to move what they have stopped');
  db.now += 61;
  works();
  pc.computers = [{ id: 'Mac', name: 'Mac', agents: [{ id: 'c', installed: true }] }];
  await pc.tick();
  assert.deepEqual(pc.queued().map((j) => [j.state, j.home]), [['home', 'Mac']], 'its commits are there');
  await pc.startNow('DOM-1');
  assert.equal(pc.running.size, 1, 'the owner may choose otherwise');
  await ended(pc);
  await mac.tick();
  assert.deepEqual(mac.queued().map((j) => j.state), ['home'], 'and it stays there');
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
  assert.deepEqual([r.running.size, r.queue[0].elsewhere, r.queued()], [0, 'PC', []]);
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

test('computers share new issues, and what only one of them can go on with waits for it', async () => {
  const db = server();
  db.issues = [1, 2, 3].map((n) => ({ ...issue, identifier: `DOM-${n}` }));
  const [mac, pc] = [computer(db, 'Mac'), computer(db, 'PC')];
  for (const r of [mac, pc]) Object.assign(r.settings(), { maxParallel: 1 });
  sleeps();
  await Promise.all([mac.tick(), pc.tick()]);
  assert.deepEqual([mac.running.size, pc.running.size], [1, 1]);
  const [first, second] = [...mac.running.keys(), ...pc.running.keys()];
  assert.notEqual(first, second);
  await Promise.all([started(mac, first), started(pc, second)]);
  for (const [r, id] of [[mac, first], [pc, second]]) {
    r.stop(id);
    await ended(r);
    r.stopped.clear();
    r.holds = () => true;
  }
  db.now += 61;
  await mac.tick();
  // Without the agent there, nobody would ever go on with it.
  mac.computers = [{ id: 'PC', name: 'PC', agents: [{ id: 'c', installed: false }] }];
  await mac.tick();
  assert.equal(mac.queued().find((j) => j.id === second).home, '');
  mac.computers[0].agents[0].installed = true;
  await mac.tick();
  const states = Object.fromEntries(mac.queued().map((j) => [j.id, j.home]));
  assert.deepEqual(states, { [first]: '', [second]: 'PC', 'DOM-3': '' });
});

test('an evaluation stays with the computer that began it until its report is out', async () => {
  const db = server();
  db.issues[0].kind = 'task';
  const [mac, pc] = [computer(db, 'Mac', [step('review', 'Todo')]), computer(db, 'PC', [step('review', 'Todo')])];
  Object.assign(mac.settings(), { maxParallel: 1 });
  sleeps();
  await mac.tick();
  await started(mac, 'DOM-1#e0');
  mac.stop('DOM-1#e0');
  await ended(mac);
  await pc.tick();
  assert.deepEqual([pc.queue.map((j) => j.elsewhere), pc.queued()], [['Mac'], []], 'between two runs of it as well');
  const round = mac.state.evaluations['DOM-1'];
  Object.assign(round, { list: [{ name: 'Looks', check: 'Look' }], scores: [{ name: 'Looks', score: 9, reason: 'Fine' }] });
  const told = [];
  mac.site.evaluate = async (id) => {
    told.push(id);
    db.issues = [];
  };
  mac.holds = () => true;
  await mac.tick();
  await settled(mac);
  assert.deepEqual([told, mac.state.evaluations], [['DOM-1'], {}]);
  assert.equal(db.log.at(-1), 'Mac gives DOM-1#e');
});

test('a computer that helps takes neither councils nor measurements, and nothing without a folder', async () => {
  const db = server();
  const steps = [step('council', 'Council', { members: ['claude'] }), step('work', 'Todo')];
  db.issues = [{ ...issue, state: { name: 'Council' } }, { ...issue, identifier: 'DOM-2', measure: true, assignee: 'c' }, { ...issue, identifier: 'DOM-3' }];
  const queued = async (project) => {
    const r = computer(db, 'PC', steps);
    Object.assign(r.settings().projects.Farm, project);
    r.holds = () => true;
    await r.tick();
    return r.queued().map((j) => [j.id, j.state]).sort();
  };
  assert.equal((await queued({ shared: true })).length, 3);
  assert.deepEqual((await queued({ shared: true, helps: true })).map(([id]) => id), ['DOM-3']);
  assert.deepEqual(await queued({ shared: true, helps: true, folder: '' }), [['DOM-3', 'no_folder']]);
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

test('the evaluator of a shared project is told what main on the server is at', async () => {
  const db = server();
  db.issues[0].kind = 'task';
  const r = computer(db, 'PC', [step('review', 'Todo')]);
  r.settings().projects.Farm.shared = true;
  mock.method(require('../src/mainline'), 'look', async () => ({ main: 'origin/main', branch: 'main', commit: 'abc Add a pig', error: '' }));
  const prompts = [];
  mock.method(claude, 'command', ({ prompt }) => {
    prompts.push(prompt);
    return { bin: process.execPath, args: ['-e', ''] };
  });
  await r.tick();
  await ended(r);
  assert.match(prompts[0], /judge what is in `origin\/main`/);
  assert.match(prompts[0], /it is at abc Add a pig/);
});

// Two clones of one server, and an agent that commits in the first of them.
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
function clones() {
  const root = fs.mkdtempSync(path.join(dir, 'git-'));
  git(root, 'init', '-q', '--bare', '-b', 'main', 'server');
  return ['mac', 'pc'].map((name) => {
    const folder = path.join(root, name);
    git(root, 'clone', '-q', 'server', name);
    for (const [k, v] of [['user.name', name], ['user.email', `${name}@example.com`]]) git(folder, 'config', k, v);
    if (name === 'mac') {
      git(folder, 'commit', '-q', '--allow-empty', '-m', 'Start');
      git(folder, 'push', '-q', 'origin', 'HEAD:main');
    }
    return folder;
  });
}
const shares = (r, folder) => Object.assign(r.settings().projects.Farm, { shared: true, pushMain: true, folder });

test('another computer goes on with the work of one that has died, from its commits', async () => {
  const db = server();
  const [macFolder, pcFolder] = clones();
  const steps = [step('work', 'Todo', { progress: 'In Progress', progressId: 'p' })];
  const [mac, pc] = [computer(db, 'Mac', steps), computer(db, 'PC', steps)];
  shares(mac, macFolder);
  shares(pc, pcFolder);
  const prompts = [];
  mock.method(claude, 'command', ({ prompt }) => {
    prompts.push(prompt);
    const script = prompts.length === 1 ? "require('child_process').execSync('git switch -q -c pig && echo 1 > pig.txt && git add -A && git commit -q -m \"Add a pig\"'); setInterval(() => {}, 1000)" : 'console.log(JSON.stringify({ type: "result", is_error: false }))';
    return { bin: process.execPath, args: ['-e', script] };
  });
  mock.timers.enable({ apis: ['setInterval'] });
  await mac.tick();
  await started(mac);
  db.issues[0].state.name = 'In Progress';
  const saved = () => git(macFolder, 'ls-remote', 'origin', 'refs/domovoi/*');
  while (!saved()) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    mock.timers.tick(5 * MINUTE);
  }
  mock.timers.reset();
  assert.match(prompts[0], /every few minutes Domovoi saves your commits/);
  assert.doesNotMatch(prompts[0], /has been begun before/);
  assert.deepEqual(db.left['DOM-1'], { saved: true, unfinished: 'Todo' });

  await pc.tick();
  assert.deepEqual(pc.queued(), [], 'in a status nobody takes issues from');
  db.silent = 'Mac';
  db.now += 1000;
  await pc.tick();
  await ended(pc);
  const sha = git(macFolder, 'rev-parse', 'pig');
  assert.ok(prompts[1].includes(`\`${sha.slice(0, 12)}\` Add a pig`), prompts[1]);
  assert.equal(git(pcFolder, 'log', '-1', '--format=%s', sha), 'Add a pig', 'it is there');
  assert.deepEqual(pc.state.unlanded['DOM-1'], undefined, 'the agent has made no branch of it here');

  // The computer wakes up: its agent is stopped, and what the other has done stays.
  db.silent = '';
  await mac.leases.keep();
  await ended(mac);
  assert.equal(db.homes['DOM-1'], 'PC');
  db.issues[0].state.name = 'In Progress';
  await mac.tick();
  assert.equal(mac.running.size, 0, 'the other one has finished it');
  db.issues[0].state.name = 'Todo';
  await mac.tick();
  assert.equal(mac.running.size, 1, 'sent back, it is for whoever is free');
  await ended(mac);
});

test('work the server does not take keeps the issue at its computer', async () => {
  const db = server();
  const [macFolder] = clones();
  const mac = computer(db, 'Mac');
  shares(mac, macFolder);
  // The owner has kept a commit back, and the agent has begun from it.
  fs.writeFileSync(path.join(macFolder, 'plan.txt'), 'secret');
  git(macFolder, 'add', '-A');
  git(macFolder, 'commit', '-q', '-m', 'Not for others');
  mock.method(commits, 'made', async () => [{ sha: git(macFolder, 'rev-parse', 'pig') }]);
  mock.method(claude, 'command', () => ({ bin: process.execPath, args: ['-e', "require('child_process').execSync('git switch -q -c pig && echo 1 > pig.txt && git add -A && git commit -q -m Pig'); console.log(JSON.stringify({ type: 'result', is_error: false }))"] }));
  await mac.tick();
  await ended(mac);
  assert.deepEqual(db.left['DOM-1'], { saved: false, unfinished: null });
  assert.match(mac.state.saves['DOM-1'].failed, /not of this issue/);
  assert.equal(git(macFolder, 'ls-remote', 'origin', 'refs/domovoi/*'), '');
});

test('what the app was doing when it died starts again in a shared project', async () => {
  const db = server();
  const r = computer(db, 'Mac');
  shares(r, clones()[0]);
  sleeps();
  await r.tick();
  await started(r);
  const left = structuredClone(r.state.begun);
  assert.equal(left['DOM-1'].job.id, 'DOM-1');
  r.stop('DOM-1');
  await ended(r);
  assert.deepEqual([r.state.begun, db.left['DOM-1'].unfinished], [{}, null], 'stopped by hand, it stays so');
  const pending = { project: 'Farm', title: 'Cow', comments: [{ body: 'Hi', agent: 'claude' }] };
  mock.method(store, 'loadState', () => ({ ...store.freshState(), begun: { ...left, 'DOM-2': { pending } }, pending: { 'DOM-2': { ...pending, comments: [{ body: 'More', agent: 'claude' }] } } }));
  const { state } = computer(db, 'Mac');
  assert.equal(state.retry['DOM-1'].id, 'DOM-1');
  assert.deepEqual(state.pending['DOM-2'].comments.map((c) => c.body), ['Hi', 'More']);
});

test('an issue whose run has ended goes to whichever computer is free, one cut short stays', async () => {
  const db = server();
  const [macFolder, pcFolder] = clones();
  const steps = [step('work', 'Todo', { progress: 'In Progress', progressId: 'p' })];
  const [mac, pc] = [computer(db, 'Mac', steps), computer(db, 'PC', steps)];
  shares(mac, macFolder);
  shares(pc, pcFolder);
  pc.computers = [{ id: 'Mac', name: 'Mac', agents: [{ id: 'c', installed: true }] }];
  const prompts = [];
  let ok = true;
  mock.method(claude, 'command', ({ prompt }) => {
    prompts.push(prompt);
    return { bin: process.execPath, args: ['-e', `console.log(JSON.stringify({ type: "result", is_error: ${!ok} }))`] };
  });
  ok = false;
  await mac.tick();
  await ended(mac);
  assert.deepEqual(db.left['DOM-1'], { saved: true, unfinished: 'Todo' });
  await pc.tick();
  assert.deepEqual([pc.running.size, pc.queued().map((j) => [j.state, j.home])], [0, [['home', 'Mac']]], 'the Mac tries again by itself');
  ok = true;
  await mac.tick();
  await ended(mac);
  // The evaluator has sent it back.
  await pc.tick();
  assert.equal(pc.running.size, 1);
  await ended(pc);
  assert.equal(db.homes['DOM-1'], 'PC');
  assert.match(prompts.at(-1), /has been begun before[\s\S]*what was finished is in `origin\/main`/);
  assert.doesNotMatch(prompts[0], /has been begun before/);
});

test('the order of the queue is one for all computers', async () => {
  const db = server();
  db.issues = [1, 2, 3].map((n) => ({ ...issue, identifier: `DOM-${n}` }));
  const [mac, pc] = [computer(db, 'Mac'), computer(db, 'PC')];
  for (const r of [mac, pc]) r.holds = () => true;
  const ids = async (r) => {
    await r.tick();
    return r.queued().map((j) => j.id);
  };
  assert.deepEqual(await ids(mac), ['DOM-1', 'DOM-2', 'DOM-3']);
  mac.state.queueOrder = ['DOM-2', 'DOM-1', 'DOM-3']; // set before the computers shared it
  assert.deepEqual(await ids(mac), ['DOM-2', 'DOM-1', 'DOM-3']);
  await pc.reorder(['DOM-3', 'DOM-1', 'DOM-2']);
  assert.deepEqual([await ids(mac), await ids(pc)], [db.order, db.order]);
  assert.deepEqual(db.order, ['DOM-3', 'DOM-1', 'DOM-2']);
});

test('a comment one computer has failed on twice waits for a newer one on the others too', async () => {
  const db = server();
  db.issues = [];
  const comment = { id: 'k', body: 'Pink, please', createdAt: '2030-01-01T10:00:00Z', user: {}, mentions: [{ id: 'c' }], issue };
  db.comments = [comment];
  const [mac, pc] = [computer(db, 'Mac'), computer(db, 'PC')];
  pc.holds = () => true;
  await pc.tick();
  assert.equal(pc.queued().length, 1);
  mac.site.comment = async () => 'note';
  mac.site.updatedAt = async () => issue.updatedAt;
  mock.method(claude, 'command', () => ({ bin: process.execPath, args: ['-e', 'process.exit(1)'] }));
  for (let i = 0; i < 2; i++) {
    await mac.tick();
    db.comments = [];
    await ended(mac);
  }
  assert.equal(db.marks['DOM-1']['unanswered:claude'], comment.createdAt);
  await pc.tick();
  assert.deepEqual(pc.queued(), []);
  db.comments = [{ ...comment, id: 'n', body: 'Again', createdAt: '2030-01-01T11:00:00Z' }];
  await pc.tick();
  assert.deepEqual(pc.queue[0].comments.map((c) => c.body), ['Pink, please', 'Again']);
});
