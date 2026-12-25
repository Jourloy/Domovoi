const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-test-builds-')));
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? { app: { getPath: () => dir }, safeStorage: {} } : load(name, ...rest));
const { TestBuilds, parse } = require('../src/test-builds');
const { Parcels, checked } = require('../src/parcels');
const peers = require('../src/peers');
const { Heavy } = require('../src/heavy');
const { Runner } = require('../src/runner');
const store = require('../src/store');
const stops = [];
after(() => {
  for (const p of stops) p.stop();
  fs.rmSync(dir, { recursive: true });
});

const person = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'A', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'A', GIT_COMMITTER_EMAIL: 'a@example.com' };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: person, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
const until = async (what) => {
  for (let i = 0; !what(); i++) {
    assert.ok(i < 500, `never happened: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};
const js = (code) => `node -e "${code}"`;
const BUILD = js("fs.mkdirSync('out/data', { recursive: true }); fs.copyFileSync('game.txt', 'out/game.exe'); fs.writeFileSync('out/data/empty', ''); console.log(process.env.DOMOVOI_BUILD_COMMIT)");
const recipe = (steps, more = {}) => JSON.stringify({ builds: [{ name: 'Win', os: 'windows', steps, result: 'out', ...more }] });
const MINE = { id: 'pc', name: 'PC' };
const YOURS = { id: 'mac', name: 'MacBook' };

let n = 0;
// An app: its runner with the folders of its computer.
function app() {
  const root = path.join(dir, String(++n));
  fs.mkdirSync(root);
  const runner = Object.assign(new EventEmitter(), { heavy: new Heavy(() => 1), holds: () => false, measuring: () => false, shipping: { busy: () => false }, soon() {}, poke() {}, kill: Runner.prototype.kill });
  runner.parcels = new Parcels(runner, path.join(root, 'Domovoi Builds'), path.join(root, 'out'));
  runner.parcels.addresses = () => ['127.0.0.1'];
  runner.tests = new TestBuilds(runner);
  stops.push(runner.parcels);
  const questions = [];
  runner.on('shipping-asks', (q) => questions.push(q));
  const ready = [];
  runner.on('test-build', (b) => ready.push(b));
  return { root, runner, questions, ready, parcels: runner.parcels };
}

function project(file) {
  const root = path.join(dir, String(++n));
  const [server, folder, agent] = ['server', 'game', 'agent'].map((x) => path.join(root, x));
  fs.mkdirSync(root);
  git(root, 'init', '-q', '--bare', '-b', 'main', server);
  git(root, 'clone', '-q', server, agent);
  const push = (files) => {
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(agent, name)), { recursive: true });
      fs.writeFileSync(path.join(agent, name), text);
    }
    git(agent, 'add', '-A');
    git(agent, 'commit', '-q', '-m', 'game');
    git(agent, 'push', '-q', '-u', 'origin', 'HEAD:main');
    return git(agent, 'rev-parse', 'HEAD');
  };
  push({ 'game.txt': '1', '.gitignore': 'out\n', '.domovoi/build.json': file });
  git(root, 'clone', '-q', server, folder);
  store.saveSettings({ ...store.loadSettings(), approvals: {} });
  return { folder, push, settings: { projects: { Farm: { id: 'p', folder } }, copies: {} } };
}

// The site of one builder: a build is open until it has ended.
function builder(file = recipe([BUILD])) {
  const c = { ...project(file), ...app() };
  const told = [];
  const queue = { builds: [{ id: 'b1', projectId: 'p', name: 'Win', os: 'windows', state: 'waiting' }], sends: [], receives: [] };
  const site = {
    testBuilt: async (id, progress) => {
      const b = queue.builds.find((x) => x.id === id);
      if (!b) throw Object.assign(new Error('stopped'), { status: 409 });
      told.push(progress);
      b.state = progress.state;
      if (['done', 'failed'].includes(progress.state)) queue.builds = queue.builds.filter((x) => x !== b);
    },
  };
  const sync = async () => {
    await c.runner.tests.sync(c.settings, site, queue);
    await until(() => !c.runner.tests.busy());
    return told.at(-1);
  };
  const allowed = async () => {
    await sync();
    await c.questions.at(-1).answer(true);
    return sync();
  };
  return { ...c, told, queue, site, sync, allowed };
}

test('the file is read as it is, and its mistakes are named', () => {
  assert.deepEqual(parse(recipe(['a'], { result: 'out/Game.app' })).targets, [{ name: 'Win', os: 'windows', steps: ['a'], result: 'out/Game.app', check: false }]);
  for (const [text, says] of [
    ['{', /JSON/],
    ['null', /builds/],
    ['{"builds": []}', /builds/],
    ['{"builds": [null]}', /name/],
    [recipe(['a'], { os: 'win' }), /“Win”.*windows/],
    [recipe([]), /“Win”.*steps/],
    ...[undefined, '', '..', '../x', 'a/../../x', '/etc', 'C:\\x', '.', 'a//b'].map((result) => [recipe(['a'], { result }), /“Win”.*result/]),
    [JSON.stringify({ builds: [1, 2].map(() => JSON.parse(recipe(['a'])).builds[0]) }), /repeat/],
  ])
    assert.throws(() => parse(text), says, text);
});

test('the newest commit on the server is built once the owner allows it, and only its result is kept', async () => {
  const c = builder();
  assert.equal((await c.sync()).state, 'approval');
  assert.deepEqual([c.questions[0].kind, c.questions[0].file, c.questions[0].steps], ['build', '.domovoi/build.json', [BUILD]]);
  await c.sync();
  assert.equal(c.questions.length, 1); // asked once, also for the next build of the same kind
  c.queue.builds.push({ ...c.queue.builds[0], id: 'b2', state: 'waiting' });
  await c.sync();
  assert.equal(c.questions.length, 1);
  c.queue.builds.pop();
  await c.questions[0].answer(true);
  // Pushed since: the agent's folder is another one, this one knows nothing of it.
  const sha = c.push({ 'game.txt': 'the newest' });
  const end = await c.sync();
  assert.deepEqual([end.state, end.commit.sha, end.commit.subject, end.size], ['done', sha, 'game', 10]);
  assert.match(end.log, new RegExp(sha));
  assert.equal(fs.readFileSync(path.join(c.parcels.out, 'b1/out/game.exe'), 'utf8'), 'the newest');
  assert.ok(!fs.existsSync(`${c.folder}-release/out`));
  assert.equal(git(c.folder, 'log', '--format=%s', '-1', 'HEAD'), 'game');
  assert.equal(fs.readFileSync(path.join(c.folder, 'game.txt'), 'utf8'), '1'); // the owner's folder is as it was
});

test('an engine that fails in silence does not pass off an older build', async () => {
  const c = builder(recipe([js("if (fs.readFileSync('game.txt', 'utf8') === '1') fs.writeFileSync('out', 'old')")]));
  assert.equal((await c.allowed()).state, 'done');
  fs.writeFileSync(`${c.folder}-release/out`, 'left by hand');
  c.push({ 'game.txt': '2' });
  c.queue.builds = [{ id: 'b2', projectId: 'p', name: 'Win', os: 'windows', state: 'waiting' }];
  const end = await c.sync();
  assert.deepEqual([end.state, end.note], ['failed', 'The commands ended without an error, but there is no out']);
});

test('what stands in the way is told: a failed command, another system, a pause; a build cut off begins again', async () => {
  const broken = builder(recipe([js('process.exit(3)')]));
  assert.equal((await broken.allowed()).note, 'Command 1 of 1 exited with code 3');
  const other = builder(recipe([BUILD], { os: 'linux' }));
  assert.match((await other.sync()).note, /no build “Win” for this system/);
  const c = builder();
  await c.runner.tests.sync({ ...c.settings, paused: true }, c.site, c.queue);
  assert.equal(c.told.length, 0);
  c.queue.builds[0].state = 'running';
  assert.equal((await c.allowed()).state, 'done');
});

// ---------- the way of a result ----------

// Two computers and what the site tells each of the other.
function pair(files, more = {}) {
  const [pc, mac] = [app(), app()];
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(pc.parcels.out, 'b1', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  const size = Object.values(files).reduce((sum, text) => sum + Buffer.byteLength(text), 0);
  const receive = { id: 'b1', projectId: 'p', project: 'Farm: the game', name: 'Mac', size, commit: 'c'.repeat(40), issues: ['DOM-1'], from: { ...MINE, online: true, peer: pc.parcels.me.fingerprint }, ...more };
  const site = { to: null, note: '', done: false, told: [] };
  site.testBuildCopy = async (id, state) => {
    site.told.push(state);
    site.to = state.state === 'ready' ? { addresses: state.addresses, port: state.port, peer: mac.parcels.me.fingerprint } : null;
    site.note = state.note ?? '';
    site.done ||= state.state === 'done';
  };
  site.testBuildTrouble = async (id, computer, note) => void (site.note = note);
  const receives = () => mac.parcels.sync(site, { sends: [], receives: site.done ? [] : [receive] });
  const sends = () => pc.parcels.sync(site, { sends: site.done ? [] : [{ id: 'b1', computer: YOURS, to: site.to }], receives: [] });
  const folder = path.join(mac.parcels.home, 'Farm_ the game', 'Mac');
  return { pc, mac, site, receive, receives, sends, folder };
}
const over = async (c) => {
  await c.receives();
  await c.sends();
  await until(() => c.site.done && !c.pc.parcels.busy() && !c.mac.parcels.busy());
};

test('the result comes to the other computer by itself, and nothing is left on the way', async () => {
  const c = pair({ 'Game/game.exe': 'x'.repeat(300_000), 'Game/data/a.pck': 'abc', 'Game/data/empty': '' });
  await over(c);
  assert.equal(fs.readFileSync(path.join(c.folder, 'Game/game.exe'), 'utf8').length, 300_000);
  assert.equal(fs.readFileSync(path.join(c.folder, 'Game/data/empty'), 'utf8'), '');
  assert.deepEqual(c.mac.ready.map((b) => [b.project, b.name, b.issues]), [['Farm: the game', 'Mac', ['DOM-1']]]);
  assert.deepEqual(c.mac.parcels.snapshot().builds.map((b) => [b.id, b.project]), [['b1', 'Farm: the game']]);
  await c.receives();
  await c.sends();
  assert.equal(c.mac.parcels.server, null); // nobody listens any more
  assert.deepEqual([fs.readdirSync(c.mac.parcels.coming), fs.readdirSync(c.pc.parcels.out)], [[], []]);
  // After a restart it is known from the folder.
  assert.deepEqual(new Parcels(c.mac.runner, c.mac.parcels.home).builds.map((b) => b.id), ['b1']);
});

test('what has come whole is not sent again while it is being unpacked', async () => {
  const c = pair({ 'game.exe': 'x' });
  let go;
  const held = new Promise((ok) => (go = ok));
  const { place } = c.mac.parcels;
  c.mac.parcels.place = async (e) => {
    e.placing = true;
    await held;
    return place.call(c.mac.parcels, e);
  };
  await c.receives();
  await c.sends();
  await until(() => !c.pc.parcels.sending.size);
  await c.sends();
  assert.deepEqual([c.pc.parcels.sending.size, c.site.note], [0, '']);
  go();
  await until(() => c.site.done);
});

test('a transfer goes on from where it was cut off', async () => {
  const c = pair({ 'a.bin': 'first', 'b.bin': '0123456789' });
  const part = path.join(c.mac.parcels.coming, 'b1');
  fs.mkdirSync(part, { recursive: true });
  fs.writeFileSync(path.join(part, 'a.bin'), 'FIRST'); // whole, so it is not sent again
  fs.writeFileSync(path.join(part, 'b.bin'), '0123');
  await over(c);
  assert.equal(fs.readFileSync(path.join(c.folder, 'a.bin'), 'utf8'), 'FIRST');
  assert.equal(fs.readFileSync(path.join(c.folder, 'b.bin'), 'utf8'), '0123456789');
});

test('a zip is unpacked with the rights of its files, and a newer build takes the place of the last one', { skip: process.platform === 'win32' }, async () => {
  const c = pair({ 'Game.zip': '' });
  const app = path.join(c.pc.root, 'Game.app');
  fs.mkdirSync(app);
  fs.writeFileSync(path.join(app, 'run'), 'new', { mode: 0o755 });
  const zip = path.join(c.pc.parcels.out, 'b1/Game.zip');
  fs.rmSync(zip);
  execFileSync('zip', ['-qr', zip, 'Game.app'], { cwd: c.pc.root });
  c.receive.size = fs.statSync(zip).size;
  fs.mkdirSync(c.folder, { recursive: true });
  fs.writeFileSync(path.join(c.folder, 'old'), '');
  fs.writeFileSync(path.join(c.folder, '.domovoi-build.json'), JSON.stringify({ id: 'b0', projectId: 'p', project: 'Farm: the game', name: 'Mac', issues: [], at: 1 }));
  await over(c);
  assert.deepEqual(fs.readdirSync(c.folder).sort(), ['.domovoi-build.json', 'Game.app']);
  assert.ok(fs.statSync(path.join(c.folder, 'Game.app/run')).mode & 0o100);
  if (process.platform === 'darwin') assert.equal(c.mac.parcels.target('b1'), path.join(c.folder, 'Game.app'));
});

test("a folder of the owner's with that name is never touched", async () => {
  const c = pair({ 'game.exe': 'x' });
  fs.mkdirSync(c.folder, { recursive: true });
  fs.writeFileSync(path.join(c.folder, 'photo'), 'x');
  await c.receives();
  await c.sends();
  await until(() => /something else is there/.test(c.site.note));
  assert.deepEqual(fs.readdirSync(c.folder), ['photo']);
  // Once it is out of the way, the build is there without being sent again.
  await until(() => !c.mac.parcels.busy());
  fs.renameSync(c.folder, `${c.folder}-mine`);
  await c.receives();
  await until(() => c.site.done);
  assert.ok(fs.existsSync(path.join(c.folder, 'game.exe')));
});

test('a computer that made the build itself has it without a network', async () => {
  const c = pair({ 'game.exe': 'x' });
  fs.cpSync(path.join(c.pc.parcels.out, 'b1'), path.join(c.mac.parcels.out, 'b1'), { recursive: true });
  await c.mac.parcels.sync(c.site, { sends: [{ id: 'b1', computer: YOURS, to: null }], receives: [c.receive] });
  await until(() => c.site.done);
  assert.equal(c.mac.parcels.server, null);
  assert.ok(fs.existsSync(path.join(c.folder, 'game.exe')));
});

test('nobody else gets the files or leaves any', async () => {
  const c = pair({ 'game.exe': 'secret' });
  await c.receives();
  const stranger = peers.identity();
  await assert.rejects(peers.dial(stranger, c.site.to).then((line) => line.ask('POST', '/b1', '[]')));
  // Somebody else at that address: the files stay here.
  const got = [];
  const fake = await peers.listen(stranger, () => true, async (req, res) => {
    got.push(req.url);
    res.end('{}');
  });
  const real = c.site.to;
  c.site.to = { ...real, port: fake.address().port };
  await c.sends();
  await until(() => /Could not connect to “MacBook”/.test(c.site.note));
  assert.deepEqual(got, []);
  fake.close();
  fake.closeAllConnections();
  // The right address is tried at once, not after a wait.
  c.site.to = real;
  await c.sends();
  await until(() => c.site.done);
});

test('a list of files that leads out of the folder is refused', () => {
  assert.equal(checked([{ path: 'a/b', size: 1 }, { path: 'a/c', link: 'b' }, { path: 'd', folder: true }]).length, 3);
  for (const bad of [
    [],
    {},
    [{ path: '../x', size: 1 }],
    [{ path: '/x', size: 1 }],
    [{ path: 'a\\..\\x', size: 1 }],
    [{ path: 'C:x', size: 1 }],
    [{ path: 'a', size: -1 }],
    [{ path: 'a' }],
    [{ path: 'a/l', link: '../../x' }],
    [{ path: 'l', link: '/etc' }],
    [{ path: 'a', size: 1 }, { path: 'a', size: 1 }],
  ])
    assert.throws(() => checked(bad), /list of files/, JSON.stringify(bad));
});

test('only addresses of a local network are told', () => {
  for (const ip of ['192.168.1.2', '10.0.0.1', '172.16.0.1', '172.31.9.9', '169.254.1.1']) assert.ok(peers.isLocal(ip), ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '100.64.0.1', '127.0.0.1']) assert.ok(!peers.isLocal(ip), ip);
});
