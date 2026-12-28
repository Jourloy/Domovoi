const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-live-'));
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? { app: { getPath: () => dir, getVersion: () => '0.0.0' }, safeStorage: {} } : load(name, ...rest));
const { Runner } = require('../src/runner');
const live = require('../src/live');
after(() => fs.rmSync(dir, { recursive: true }));

const reading = { cpu: { percent: 40, cores: 8 }, memory: { total: 100, used: 50.5, swap: null }, gpu: null };
const mine = { claude: 'c', codex: 'x' };
const runner = (settings = {}) => {
  const r = Object.assign(new Runner(path.join(__dirname, '../prompts')), { save() {}, report() {}, mine });
  const all = { maxParallel: 2, maxHeavy: 1, heavyMinutes: 60, projects: { Farm: { id: 'farm' } }, ...settings };
  r.settings = () => all;
  return r;
};
const job = (id, extra) => ({ id, title: id, agent: 'claude', kind: 'work', project: 'Farm', blockedBy: [], vars: { secret: 1 }, ...extra });

test('the queue says what each issue waits for, as the limits are spent in order', () => {
  const r = runner({ limitPerProject: true, maxPerProject: 2, limitRunsPerDay: true, maxRunsPerDay: 10 });
  r.running.set('DOM-1', job('DOM-1'));
  r.queue = [job('DOM-2', { paused: true }), job('DOM-3'), job('DOM-4'), job('DOM-5', { project: 'Other' }), job('DOM-6', { noFolder: true })];
  assert.deepEqual(r.queued().map((j) => j.state), ['paused', 'next', 'project_limit', 'waits', 'no_folder']);
  r.state.runs = 10;
  assert.equal(r.queued()[1].state, 'daily_limit');
  // An issue that waits for another one takes no place from those after it.
  r.state.runs = 0;
  r.queue = [job('DOM-2', { blockedBy: ['DOM-9'] }), job('DOM-3')];
  assert.deepEqual(r.queued().map((j) => j.state), ['blocked', 'next']);
  // A check of how heavy an issue is takes nothing from the day: the work after it does.
  r.state.runs = 9;
  r.running.clear();
  r.queue = [job('DOM-2', { kind: 'check', light: true }), job('DOM-3')];
  assert.deepEqual(r.queued().map((j) => j.state), ['next', 'next']);
});

test('issues the window does not show keep their places when the owner moves the others', async () => {
  const r = runner();
  r.queue = [job('DOM-1'), job('DOM-2', { paused: true }), job('DOM-3'), job('DOM-4')];
  await r.reorder(['DOM-4', 'DOM-1', 'DOM-3']);
  assert.deepEqual(r.state.queueOrder, ['DOM-4', 'DOM-2', 'DOM-1', 'DOM-3']);
  assert.deepEqual(r.queue.map((j) => j.id), r.state.queueOrder);
});

test('the site is told of the runs, the last lines of their logs, the heavy programs and the queue', () => {
  const r = runner();
  const now = Date.now();
  const lines = Array.from({ length: 300 }, (_, i) => `${i} ${'я'.repeat(500)}`);
  r.running.set('DOM-1', job('DOM-1', { started: now - 90_000, lines, projectId: 'farm', wrapUp: 'ready' }));
  r.running.set('DOM-2', job('DOM-2', { started: now, lines: [], stopped: 'by hand' }));
  r.heavy.take('DOM-1', { token: 'a', program: 'blender' });
  r.heavy.take('DOM-2', { token: 'b', program: 'godot' });
  r.queue = Array.from({ length: 500 }, (_, i) => job(`DOM-${i + 3}`, { title: 'я'.repeat(500) }));
  const told = live.state(r.snapshot(), r.heavy.snapshot(), reading, mine, r.settings().projects, now);
  assert.deepEqual(told.load, { cpu: 40, cores: 8, memoryUsed: 51, memoryTotal: 100, swap: null, gpu: null });
  assert.deepEqual(told.running.map((j) => [j.id, j.agentId, j.projectId, j.seconds, j.waits, j.stopping, j.lines.length]), [['DOM-1', 'c', 'farm', 90, false, false, 12], ['DOM-2', 'c', 'farm', 0, true, true, 0]]);
  assert.deepEqual(told.running.map((j) => j.wrapUp), ['ready', null]);
  assert.ok(told.running[0].lines.at(-1).startsWith('299 '));
  assert.deepEqual([told.heavy.running[0].job, told.heavy.running[0].limit, told.heavy.waiting[0].program], ['DOM-1', 60, 'godot']);
  assert.equal(told.queueTotal, 500);
  // 20 runs and a full queue fit the 256 KB that the site's proxy takes.
  const most = { ...told, running: Array(20).fill(told.running[0]) };
  assert.ok(Buffer.byteLength(JSON.stringify(most)) < 200 * 1024);
});

test('it is sent while somebody watches, and the owner’s commands are carried out', async () => {
  const r = runner();
  const did = [];
  r.stop = (id) => did.push(['stop', id]);
  r.wrapUp = (id) => did.push(['wrapUp', id]);
  r.startNow = async (id) => did.push(['start', id]);
  const answers = [
    { watched: true, commands: [{ action: 'stop', job: 'DOM-1' }, { action: 'wrapUp', job: 'DOM-3' }, { action: 'start', job: 'DOM-2' }] },
    { watched: true, commands: [] },
    { watched: false, commands: [] },
  ];
  let sent = 0;
  let watch;
  r.site = {
    live: async () => {
      const answer = answers[sent++];
      if (sent < 3) watch(); // the site asks again while this one is on its way: no wait before the next
      return answer;
    },
  };
  watch = live.watcher(r, async () => reading);
  const started = Date.now();
  await watch();
  assert.equal(sent, 3);
  assert.ok(Date.now() - started < 1500);
  assert.deepEqual(did, [['stop', 'DOM-1'], ['wrapUp', 'DOM-3'], ['start', 'DOM-2']]);
  // Out of reach: it ends quietly, and the next call starts it anew.
  r.site.live = async () => {
    sent++;
    throw new Error('offline');
  };
  await watch();
  await watch();
  assert.equal(sent, 5);
});
