const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Heavy, LOST_MS } = require('../src/heavy');

const queue = (slots = 1) => {
  const clock = { t: 0 };
  const q = new Heavy(() => clock.slots ?? slots, () => clock.t);
  return { q, clock };
};
const ask = (token, extra) => ({ token, program: 'blender', ...extra });

test('places go in order of asking, and a freed one goes to the next', () => {
  const { q } = queue(1);
  assert.deepEqual(q.take('DOM-1', ask('a')), { granted: true, minutes: 60 });
  const second = q.take('DOM-2', ask('b'));
  assert.equal(second.granted, false);
  assert.equal(second.position, 1);
  assert.deepEqual(second.running, [{ run: 'DOM-1', program: 'blender', seconds: 0 }]);
  assert.equal(q.take('DOM-3', ask('c')).position, 2);
  q.done('DOM-1', 'a');
  assert.deepEqual(q.take('DOM-3', ask('c')), { granted: false, position: 1, running: [{ run: 'DOM-2', program: 'blender', seconds: 0 }] });
  assert.deepEqual(q.take('DOM-2', ask('b')), { granted: true, minutes: 60 });
});

test('a place comes with how long its program may run, as the settings say now', () => {
  let minutes = 90;
  const q = new Heavy(() => 1, () => 0, () => minutes);
  assert.deepEqual(q.take('DOM-1', ask('a')), { granted: true, minutes: 90 });
  minutes = 0; // a site before the setting
  assert.deepEqual(q.take('DOM-1', ask('a')), { granted: true, minutes: 60 });
});

test('one that needs all places waits for them and holds back those behind it', () => {
  const { q } = queue(2);
  assert.ok(q.take('DOM-1', ask('a')).granted);
  assert.equal(q.take('DOM-2', ask('build', { exclusive: true })).granted, false);
  assert.equal(q.take('DOM-3', ask('c')).granted, false, 'a free place is not taken past the build');
  q.done('DOM-1', 'a');
  assert.ok(q.take('DOM-2', ask('build', { exclusive: true })).granted);
  assert.equal(q.take('DOM-3', ask('c')).granted, false);
  q.done('DOM-2', 'build');
  assert.ok(q.take('DOM-3', ask('c')).granted);
});

test('a place with no word for too long is free, and its holder hears of it', () => {
  const { q, clock } = queue(1);
  q.take('DOM-1', ask('a'));
  q.take('DOM-2', ask('b'));
  clock.t = LOST_MS - 1000;
  assert.equal(q.beat('DOM-1', 'a'), true);
  q.take('DOM-2', ask('b'));
  clock.t += LOST_MS + 1;
  assert.equal(q.take('DOM-3', ask('c')).granted, true, 'both went quiet');
  assert.equal(q.beat('DOM-2', 'b'), false, 'it had no place');
});

test('a program taken for lost that speaks again holds its place, so that no more start next to it', () => {
  const { q, clock } = queue(1);
  q.take('DOM-1', ask('a'));
  clock.t = LOST_MS + 1; // the computer stood still
  assert.ok(q.take('DOM-2', ask('b')).granted);
  assert.equal(q.beat('DOM-1', 'a'), true, 'it runs all the same');
  q.done('DOM-2', 'b');
  assert.equal(q.take('DOM-3', ask('c')).granted, false);
  assert.deepEqual(q.snapshot().running.map((e) => e.run), ['DOM-1']);
  q.done('DOM-1', 'a');
  assert.ok(q.take('DOM-3', ask('c')).granted);
  // One that ended while it was taken for lost does not come back.
  clock.t += LOST_MS + 1;
  q.snapshot();
  q.release('DOM-3');
  assert.equal(q.beat('DOM-3', 'c'), false);
});

test('the next program waits for memory, the only one starts unless it has run short', () => {
  const GB = 1024 ** 3;
  let spare = -1;
  const q = new Heavy(() => 3, () => 0, () => 60, () => null, () => spare);
  assert.equal(q.take('DOM-1', ask('a')).granted, false);
  assert.equal(q.snapshot().lowMemory, true);
  spare = GB;
  assert.ok(q.take('DOM-1', ask('a')).granted, 'the queue does not stand still on a small computer');
  assert.equal(q.snapshot().lowMemory, false);
  spare = 11 * GB;
  assert.equal(q.take('DOM-2', ask('b', { slots: 2 })).granted, false, 'two slots are 12 GB');
  assert.equal(q.snapshot().lowMemory, true);
  spare = 12 * GB;
  assert.ok(q.take('DOM-2', ask('b', { slots: 2 })).granted);
});

test('a run knows how long it only waited, not while a program of its own ran', () => {
  const { q, clock } = queue(1);
  const run = q.forRun('DOM-2', () => {});
  const at = (seconds) => (clock.t = seconds * 1000);
  q.take('DOM-1', ask('a'));
  run.take(ask('b'));
  at(20);
  q.beat('DOM-1', 'a');
  run.take(ask('b'));
  at(25);
  q.done('DOM-1', 'a');
  run.take(ask('b'));
  assert.equal(run.waited(), 25_000);
  at(30);
  run.take(ask('c')); // waits behind its own program
  at(40);
  run.done({ token: 'b', code: 0 });
  assert.equal(run.waited(), 25_000);
});

test('a run that ends gives up what it holds and waits for', () => {
  const { q } = queue(1);
  q.take('DOM-1', ask('a'));
  q.take('DOM-1', ask('a2'));
  q.take('DOM-2', ask('b'));
  q.release('DOM-1');
  assert.ok(q.take('DOM-2', ask('b')).granted);
  assert.deepEqual(q.snapshot().waiting, []);
});

test('a run is idle while all its programs wait, and no longer once one was killed or runs', () => {
  const { q, clock } = queue(1);
  q.take('DOM-1', ask('a'));
  q.take('DOM-2', ask('b'));
  assert.deepEqual(['DOM-1', 'DOM-2', 'DOM-3'].map((run) => q.idle(run)), [false, true, false]);
  q.take('DOM-1', ask('a2'));
  assert.equal(q.idle('DOM-1'), false, 'one more program waits next to the one that runs');
  clock.t = LOST_MS + 1;
  assert.equal(q.idle('DOM-2'), false);
});

test('one run cannot free or keep the place of another', () => {
  const { q } = queue(1);
  q.take('DOM-1', ask('a'));
  assert.equal(q.done('DOM-2', 'a'), undefined);
  assert.equal(q.beat('DOM-2', 'a'), false);
  assert.equal(q.take('DOM-2', ask('b')).granted, false);
});

test('more places on the site let those waiting go at their next turn', () => {
  const { q, clock } = queue(1);
  q.take('DOM-1', ask('a'));
  assert.equal(q.take('DOM-2', ask('b')).granted, false);
  clock.slots = 2;
  assert.ok(q.take('DOM-2', ask('b')).granted);
});

test('a program keeps the number of its place, and a freed number goes to the next', () => {
  const { q } = queue(2);
  q.take('DOM-1', ask('a'));
  q.take('DOM-2', ask('b', { limit: 30 }));
  q.take('DOM-3', ask('c'));
  q.done('DOM-1', 'a');
  const shown = q.snapshot().running.map(({ run, places, limit }) => ({ run, places, limit }));
  assert.deepEqual(shown, [{ run: 'DOM-2', places: [1], limit: 30 }, { run: 'DOM-3', places: [0], limit: undefined }], 'DOM-3 has not been told of its place yet');
  q.take('DOM-3', ask('c', { limit: 240 }));
  assert.equal(q.snapshot().running[1].limit, 60, 'no longer than the owner allows');
});

test('a program takes as many places as it asks for, or all when there are fewer', () => {
  const { q, clock } = queue(3);
  assert.ok(q.take('DOM-1', ask('unreal', { slots: 2 })).granted);
  assert.ok(q.take('DOM-2', ask('a')).granted);
  assert.equal(q.take('DOM-3', ask('b', { slots: 2 })).granted, false);
  q.done('DOM-2', 'a');
  assert.equal(q.take('DOM-3', ask('b', { slots: 2 })).granted, false, 'one is free, it needs two');
  assert.equal(q.take('DOM-4', ask('c')).granted, false, 'and those behind it wait too');
  q.done('DOM-1', 'unreal');
  assert.deepEqual(q.snapshot().running.map(({ run, places }) => ({ run, places })), [{ run: 'DOM-3', places: [0, 1] }, { run: 'DOM-4', places: [2] }]);
  // Fewer places: those that run go on, the next one waits for all there is.
  clock.slots = 1;
  assert.equal(q.take('DOM-5', ask('d', { slots: 2 })).granted, false);
  q.done('DOM-3', 'b');
  assert.equal(q.take('DOM-5', ask('d', { slots: 2 })).granted, false);
  q.done('DOM-4', 'c');
  assert.ok(q.take('DOM-5', ask('d', { slots: 2 })).granted);
  assert.deepEqual(q.snapshot().running[0].places, [0]);
});

test('the run log tells when a program waits, starts and ends', () => {
  const { q, clock } = queue(1);
  const lines = [];
  const first = q.forRun('DOM-1', (l) => lines.push(l));
  const second = q.forRun('DOM-2', (l) => lines.push(l));
  first.take(ask('a'));
  second.take(ask('b'));
  second.take(ask('b'));
  clock.t = 12 * 60_000;
  first.beat(ask('a'));
  first.done({ token: 'a', code: 0 });
  second.take(ask('b'));
  second.take(ask('b'));
  assert.deepEqual(lines, ['▶ heavy: blender', '⏳ heavy: blender waits, 1 in line', '■ heavy: blender, 12 min, code 0', '▶ heavy: blender']);
});

// The whole way: cli.js in an agent's shell, the run's folder, serve() in the app.
test('domovoi heavy runs one program at a time and passes on its exit code', async () => {
  const fs = require('node:fs');
  const Module = require('node:module');
  const os = require('node:os');
  const path = require('node:path');
  const { execFile } = require('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-heavy-'));
  const load = Module._load;
  Module._load = (name, ...rest) => (name === 'electron' ? { app: { getPath: () => dir, getVersion: () => '0.0.0' }, safeStorage: {} } : load(name, ...rest));
  const commands = require('../src/commands');
  require('../src/store'); // loaded by serve(), still with this Electron
  Module._load = load;
  let minutes = 60;
  const q = new Heavy(() => 1, Date.now, () => minutes);
  const desks = ['DOM-1', 'DOM-2'].map((run) => commands.serve({ heavy: q.forRun(run, () => {}) }));
  const cli = path.join(__dirname, '../src/cli.js');
  const domovoi = (desk, args) =>
    new Promise((resolve) =>
      execFile(process.execPath, [cli, 'heavy', ...args], { env: { ...process.env, DOMOVOI_RUN: desk.dir } }, (e, stdout) => resolve({ code: e?.code ?? 0, stdout })),
    );
  const program = 'console.log("start", Date.now()); setTimeout(() => { console.log("end", Date.now()); process.exit(3) }, 1500)';
  try {
    const first = domovoi(desks[0], ['--', process.execPath, '-e', program]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const [a, b] = await Promise.all([first, domovoi(desks[1], ['--exclusive', '--', process.execPath, '-e', program])]);
    const at = (out, word) => Number(out.match(new RegExp(`${word} (\\d+)`))[1]);
    assert.equal(a.code, 3);
    assert.equal(b.code, 3);
    assert.ok(at(b.stdout, 'start') >= at(a.stdout, 'end'), `${a.stdout}\n${b.stdout}`);
    assert.deepEqual(q.snapshot().running, []);
    for (const options of [['--limit', '0'], ['--slots', '9'], ['--slots'], ['--slot', '2']]) {
      const wrong = await domovoi(desks[0], [...options, '--', 'blender']);
      assert.equal(wrong.code, 1);
      assert.match(wrong.stdout, /Usage: domovoi heavy/);
    }
    const weighed = domovoi(desks[0], ['--limit', '5', '--slots', '2', '--', process.execPath, '-e', program]);
    while (!q.list.length) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(q.list[0].slots, 2);
    assert.equal((await weighed).code, 3);
    minutes = 0.005; // 300 ms: the owner's limit stops the program, a longer --limit does not stretch it
    const long = await domovoi(desks[0], ['--limit', '240', '--', process.execPath, '-e', 'setTimeout(() => {}, 10000)']);
    assert.equal(long.code, 124);
    assert.match(long.stdout, /ran past its limit/);
    assert.deepEqual(q.snapshot().running, []);
  } finally {
    for (const d of desks) d.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
