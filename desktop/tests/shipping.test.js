const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-shipping-')));
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? { app: { getPath: () => dir }, safeStorage: {} } : load(name, ...rest));
const { Shipping, parse, tail, outputs } = require('../src/shipping');
const { Heavy } = require('../src/heavy');
const { Runner } = require('../src/runner');
const store = require('../src/store');
after(() => fs.rmSync(dir, { recursive: true }));

const person = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'A', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'A', GIT_COMMITTER_EMAIL: 'a@example.com' };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: person, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
const until = async (what) => {
  for (let i = 0; !what(); i++) {
    assert.ok(i < 500, `never happened: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};
const js = (code) => `node -e "${code}"`;
// Says where it runs and what it was given.
const BUILD = js("fs.appendFileSync(process.env.DOMOVOI_RELEASE_OUTPUT, 'BuildID=7\\n'); console.log('built', fs.readFileSync('game.txt', 'utf8'), process.env.DOMOVOI_RELEASE_CHANNEL)");
const recipe = (steps, more = {}) => JSON.stringify({ channels: ['testing'], targets: [{ name: 'Mac', os: 'macos', steps }], ...more });

let n = 0;
// A project in `sub` of its repository when it is given, pushed with a release file.
function setup(file = recipe([BUILD]), { sub = '' } = {}) {
  const root = path.join(dir, String(++n));
  const [server, folder] = ['server', 'game'].map((x) => path.join(root, x));
  fs.mkdirSync(root);
  git(root, 'init', '-q', '--bare', '-b', 'main', server);
  git(root, 'clone', '-q', server, folder);
  const project = path.join(folder, sub);
  const push = (files) => {
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
      fs.writeFileSync(path.join(project, name), text);
    }
    git(folder, 'add', '-A');
    git(folder, 'commit', '-q', '-m', `game ${files['game.txt'] ?? ''}`);
    git(folder, 'push', '-q', '-u', 'origin', 'HEAD:main');
    return git(folder, 'rev-parse', 'HEAD');
  };
  const sha = push({ 'game.txt': '1', '.domovoi/release.json': file });
  git(folder, 'remote', 'set-head', 'origin', 'main');
  const id = `p${n}`;
  const settings = { projects: { Farm: { id, folder: project } }, copies: {} };
  store.saveSettings({ ...store.loadSettings(), approvals: {} });
  const heavy = new Heavy(() => 1);
  const runner = Object.assign(new EventEmitter(), { heavy, holds: () => false, measuring: () => false, tests: { busy: () => false }, soon() {}, poke() {}, kill: Runner.prototype.kill });
  const shipping = new Shipping(runner);
  const questions = [];
  runner.on('shipping-asks', (q) => questions.push(q));
  // The site: a target is open until it has ended, as in backend/src/shipments.rs.
  const target = { id: 't', attempt: 1, state: 'waiting', projectId: id, sha, channel: 'testing', name: 'Mac', os: 'macos', check: false, results: {} };
  const told = [];
  const site = {
    open: [target],
    shipments: async () => site.open.map((t) => ({ ...t })),
    shipped: async (t, progress) => {
      const own = site.open.find((x) => x.id === t.id && x.attempt === t.attempt);
      if (!own) throw Object.assign(new Error('stopped'), { status: 409 });
      told.push(progress);
      own.state = progress.state;
      if (['done', 'failed'].includes(progress.state)) site.open = site.open.filter((x) => x !== own);
    },
  };
  const sync = async () => {
    await shipping.sync(settings, site);
    await until(() => !shipping.busy());
    return told.at(-1);
  };
  const allowed = async () => {
    await sync();
    await questions.at(-1).answer(true);
    return sync();
  };
  return { root, folder, project, push, sha, settings, runner, shipping, questions, target, told, site, sync, allowed };
}

test('the file is read as it is, and its mistakes are named', () => {
  const file = parse(recipe(['a', 'b'], { check: { os: 'linux', steps: ['c'] } }));
  assert.deepEqual(file.channels, ['testing']);
  assert.deepEqual(file.targets, [{ name: 'Mac', os: 'macos', steps: ['a', 'b'], check: false }, { name: 'Check', os: 'linux', steps: ['c'], check: true }]);
  for (const [text, says] of [
    ['{', /JSON/],
    ['null', /targets/],
    ['{"targets": []}', /targets/],
    ['{"targets": [null]}', /name/],
    ['{"targets": [{"name": "Mac", "os": "mac", "steps": ["a"]}]}', /“Mac”.*macos/],
    [recipe([]), /“Mac”.*steps/],
    [recipe('a'), /“Mac”.*steps/],
    [recipe(['a'], { channels: 'testing' }), /channels/],
    [recipe(['a'], { check: { name: 'Mac', os: 'macos', steps: ['a'] } }), /repeat/],
  ])
    assert.throws(() => parse(text), says, text);
});

test('the site hears of the pushed commit and never of the commands', async () => {
  const c = setup();
  const [plan] = await c.shipping.plans(c.settings);
  assert.deepEqual([plan.project, plan.commit.sha, plan.commit.subject, plan.channels, plan.error], [c.settings.projects.Farm.id, c.sha, 'game 1', ['testing'], null]);
  assert.deepEqual(plan.targets, [{ name: 'Mac', os: 'macos', check: false }]);
  assert.ok(!JSON.stringify(plan).includes('node -e'));
  // Not pushed: not offered.
  fs.writeFileSync(path.join(c.folder, 'game.txt'), 'mine');
  git(c.folder, 'commit', '-qam', 'mine');
  c.shipping.known.clear();
  assert.equal((await c.shipping.plans(c.settings))[0].commit.sha, c.sha);
  const broken = setup('{');
  assert.match((await broken.shipping.plans(broken.settings))[0].error, /JSON/);
  const without = setup();
  git(without.folder, 'rm', '-q', '.domovoi/release.json');
  without.push({ 'game.txt': '2' });
  assert.deepEqual(await without.shipping.plans(without.settings), []);
});

test('nothing runs until the owner allows the commands, and changed ones are asked about again', async () => {
  const c = setup();
  assert.equal((await c.sync()).state, 'approval');
  assert.ok(!fs.existsSync(`${c.folder}-release`));
  assert.deepEqual(c.questions[0].steps, [BUILD]);
  await c.sync();
  assert.equal(c.questions.length, 1); // asked once
  await c.questions[0].answer(true);
  const end = await c.sync();
  assert.deepEqual([end.state, end.outputs, end.step, end.steps], ['done', { BuildID: '7' }, 1, 1]);
  assert.match(end.log, /built 1 testing/);

  // The same commands at the next commit run at once; others wait for the owner.
  c.site.open = [{ ...c.target, id: 't2', state: 'waiting', sha: c.push({ 'game.txt': '2' }) }];
  assert.match((await c.sync()).log, /built 2 testing/);
  assert.equal(c.questions.length, 1);
  c.site.open = [{ ...c.target, id: 't3', state: 'waiting', sha: c.push({ '.domovoi/release.json': recipe([js('process.exit(0)')]) }) }];
  assert.equal((await c.sync()).state, 'approval');
  await c.questions[1].answer(false);
  assert.match(c.told.at(-1).note, /not allowed/);
  assert.deepEqual(c.site.open, []);
});

test('a question about a release stopped on the site is closed, and its answer allows nothing', async () => {
  const c = setup();
  await c.sync();
  c.site.open = [];
  await c.sync();
  assert.ok(c.questions[0].signal.aborted);
  await c.questions[0].answer(true);
  assert.deepEqual(store.loadSettings().approvals, {});
});

test("the build has a copy of its own: the owner's edits stay out and as they are, what was built before is used again", async () => {
  const c = setup(recipe([js("fs.appendFileSync('cache/x', 'x'); fs.writeFileSync('junk', ''); console.log('cache', fs.readFileSync('cache/x', 'utf8'), fs.readFileSync('game.txt', 'utf8'))")]));
  c.target.sha = c.push({ '.gitignore': 'cache/', 'game.txt': '2' });
  fs.writeFileSync(path.join(c.folder, 'game.txt'), 'mine');
  const failed = await c.allowed(); // there is no cache/ yet
  assert.deepEqual([failed.state, failed.note], ['failed', 'Command 1 of 1 exited with code 1']);
  const copy = `${c.folder}-release`;
  fs.mkdirSync(path.join(copy, 'cache'));
  fs.writeFileSync(path.join(copy, 'game.txt'), 'edited by a build');
  c.site.open = [{ ...c.target, state: 'waiting', attempt: 2 }];
  assert.match((await c.sync()).log, /cache x 2/);
  assert.ok(fs.existsSync(path.join(copy, 'junk')));
  c.site.open = [{ ...c.target, state: 'waiting', attempt: 3 }];
  assert.match((await c.sync()).log, /cache xx 2/);
  assert.equal(fs.readFileSync(path.join(c.folder, 'game.txt'), 'utf8'), 'mine');
  assert.equal(git(c.folder, 'branch', '--show-current'), 'main');
});

test("a folder of the owner's with that name is never touched", async () => {
  const c = setup();
  fs.mkdirSync(`${c.folder}-release`);
  fs.writeFileSync(path.join(`${c.folder}-release`, 'photo'), 'x');
  const end = await c.allowed();
  assert.equal(end.state, 'failed');
  assert.match(end.note, /something else is there/);
  assert.deepEqual(fs.readdirSync(`${c.folder}-release`), ['photo']);
  // So is a copy of the same repository the owner made.
  const own = setup();
  git(own.folder, 'worktree', 'add', '-q', '--detach', `${own.folder}-release`);
  fs.writeFileSync(path.join(`${own.folder}-release`, 'game.txt'), 'mine');
  assert.match((await own.allowed()).note, /something else is there/);
  assert.equal(fs.readFileSync(path.join(`${own.folder}-release`, 'game.txt'), 'utf8'), 'mine');
});

test('a project in a folder of its repository is built in that folder', async () => {
  const c = setup(recipe([BUILD]), { sub: 'apps/game' });
  assert.equal((await c.shipping.plans(c.settings)).length, 1);
  assert.match((await c.allowed()).log, /built 1 testing/);
  assert.ok(fs.existsSync(`${c.folder}-release/apps/game/game.txt`));
});

test('the commands go one after another to the first that fails, and the check gets the results', async () => {
  const c = setup(recipe([js("console.log('one')"), js("console.log('two'); process.exit(6)"), js("console.log('three')")], { check: { os: 'macos', steps: [js("console.log(fs.readFileSync(process.env.DOMOVOI_RELEASE_RESULTS, 'utf8'))")] } }));
  const end = await c.allowed();
  assert.deepEqual([end.state, end.step, end.note], ['failed', 2, 'Command 2 of 3 exited with code 6']);
  assert.match(end.log, /^one$[^]*^two$/m);
  assert.doesNotMatch(end.log, /^three$/m);
  c.site.open = [{ ...c.target, id: 'check', name: 'Check', check: true, state: 'waiting', results: { Mac: { BuildID: '7' } } }];
  assert.match((await c.allowed()).log, /{"Mac":{"BuildID":"7"}}/);
});

test('a stop on the site ends the command with its children', async () => {
  const c = setup(recipe([js("fs.writeFileSync('pid', String(process.pid)); setInterval(() => {}, 1000)")]));
  await c.sync();
  await c.questions[0].answer(true);
  await c.shipping.sync(c.settings, c.site);
  const file = `${c.folder}-release/pid`;
  await until(() => fs.existsSync(file) && fs.readFileSync(file, 'utf8'));
  assert.deepEqual(c.shipping.snapshot(), { project: 'Farm', target: 'Mac', step: 1, steps: 1 });
  c.site.open = [];
  await c.sync();
  const pid = Number(fs.readFileSync(file, 'utf8'));
  await until(() => {
    try {
      return !process.kill(pid, 0);
    } catch {
      return true;
    }
  });
  assert.deepEqual(c.runner.heavy.snapshot().running, []);
});

test('a release waits for the heavy programs of agents and for a measurement', async () => {
  const c = setup();
  await c.sync();
  await c.questions[0].answer(true);
  c.runner.measuring = () => true;
  await c.sync();
  assert.equal(c.target.state, 'approval');
  c.runner.measuring = () => false;
  c.runner.heavy.take('DOM-1', { token: 'a', program: 'UnrealEditor' });
  await c.shipping.sync(c.settings, c.site);
  await until(() => c.told.at(-1).note.startsWith('Waiting'));
  assert.doesNotMatch(c.told.at(-1).log, /built/);
  c.runner.heavy.release('DOM-1');
  assert.equal((await c.sync()).state, 'done');
});

test('a build cut off by the end of the app is told as failed, not begun again by itself', async () => {
  const c = setup();
  c.target.state = 'running';
  await c.shipping.sync(c.settings, c.site);
  assert.match(c.told[0].note, /closed/);
  assert.equal(c.shipping.busy(), false);
  assert.equal(c.questions.length, 0);
});

test('a log is cut from its beginning and has no colours or written-over lines', () => {
  const file = path.join(dir, 'log');
  fs.writeFileSync(file, '\x1b[32mok\x1b[0m\r\n10%\r50%\r100%\nend\n');
  assert.equal(tail(file), 'ok\n100%\nend\n');
  fs.writeFileSync(file, 'first line\nsecond\nthird\n');
  assert.equal(tail(file, 10), 'third\n');
  assert.equal(tail(path.join(dir, 'none')), '');
  fs.writeFileSync(file, 'BuildID=12\r\nurl = https://example.com/?a=b\nnoise\n=x\n');
  assert.deepEqual(outputs(file), { BuildID: '12', url: 'https://example.com/?a=b' });
});
