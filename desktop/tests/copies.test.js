const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');
const { EventEmitter } = require('node:events');

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-copies-')));
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? { app: { getPath: () => dir }, safeStorage: {} } : load(name, ...rest));
const { Copies, isEditor } = require('../src/copies');
const { Heavy } = require('../src/heavy');
const { buildKey } = require('../src/builds');
const { Runner } = require('../src/runner');
after(() => fs.rmSync(dir, { recursive: true }));

const person = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'A', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'A', GIT_COMMITTER_EMAIL: 'a@example.com' };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: person, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
const commit = (cwd, file, text) => {
  fs.writeFileSync(path.join(cwd, file), text);
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-q', '-m', `${file} ${text}`);
};
const BUILD = 'node -e "fs.appendFileSync(\'../built\', fs.readFileSync(\'game.txt\'))"';

// The PC pushes to a server, this computer has a copy of it.
let n = 0;
function setup(build = BUILD, project = {}) {
  const root = path.join(dir, String(++n));
  const [server, pc, folder] = ['server', 'pc', 'mac'].map((x) => path.join(root, x));
  fs.mkdirSync(root);
  git(root, 'init', '-q', '--bare', '-b', 'main', server);
  git(root, 'clone', '-q', server, pc);
  commit(pc, 'game.txt', '1');
  git(pc, 'push', '-q', '-u', 'origin', 'HEAD:main');
  git(root, 'clone', '-q', server, folder);
  const settings = { projects: { Farm: { id: 'f', folder, elsewhere: 'PC', ...project } }, copies: { f: { on: true, build } } };
  const runner = Object.assign(new EventEmitter(), { heavy: new Heavy(() => 2), state: { copies: {} }, settings: () => settings, save() {}, measuring: () => false, holds: () => false, kill: Runner.prototype.kill });
  const failures = [];
  runner.on('copy-failed', (f) => failures.push(f.state));
  const copies = new Copies(runner);
  copies.editorOpen = async () => false;
  const push = (text, file = 'game.txt') => {
    commit(pc, file, text);
    git(pc, 'push', '-q', 'origin', 'HEAD:main');
  };
  return {
    copies, runner, settings, folder, pc, push, failures,
    look: async () => {
      copies.at = 0;
      await copies.check();
      clearTimeout(copies.timer);
      return copies.status.f?.state;
    },
    game: () => fs.readFileSync(path.join(folder, 'game.txt'), 'utf8'),
    built: () => (fs.existsSync(path.join(root, 'built')) ? fs.readFileSync(path.join(root, 'built'), 'utf8') : ''),
  };
}

test('a copy goes forward to what was pushed and each commit is built once', async () => {
  const c = setup();
  assert.equal(await c.look(), 'current');
  c.push('2');
  assert.equal(await c.look(), 'current');
  assert.equal(await c.look(), 'current');
  assert.equal(c.game(), '2');
  assert.equal(c.built(), '12');
  assert.match(c.copies.status.f.commit, /game\.txt 2$/);
});

test('without a command nothing is built; a project of this computer, or one turned off, is left alone', async () => {
  const plain = setup('');
  plain.push('2');
  assert.equal(await plain.look(), 'current');
  assert.equal(plain.game(), '2');
  const here = setup(BUILD, { elsewhere: '' });
  here.push('2');
  assert.equal(await here.look(), undefined);
  const off = setup();
  off.settings.copies.f.on = false;
  off.push('2');
  assert.equal(await off.look(), undefined);
  assert.deepEqual([here.game(), off.game()], ['1', '1']);
});

test('an open editor and a measurement hold the folder as it is', async () => {
  const c = setup();
  await c.look();
  c.push('2');
  c.copies.editorOpen = async () => true;
  assert.equal(await c.look(), 'waiting');
  c.copies.editorOpen = async () => false;
  c.runner.measuring = () => true;
  assert.equal(await c.look(), 'waiting');
  assert.equal(c.game(), '1');
  c.runner.measuring = () => false;
  assert.equal(await c.look(), 'current');
  assert.equal(c.game(), '2');
});

test('a local build protects the copy through the fast-forward and build', { timeout: 12000 }, async () => {
  const c = setup();
  c.push('2');
  const { heavy } = c.runner;
  heavy.take('Codex', { token: 'agent', program: 'cargo', build: buildKey(c.folder) });
  const looking = c.look();
  while (c.copies.status.f?.state !== 'waiting') await new Promise((r) => setTimeout(r, 20));
  assert.ok(heavy.snapshot().waiting[0].conflict);
  assert.equal(c.game(), '1');
  assert.equal(c.built(), '');
  heavy.release('Codex');
  assert.equal(await looking, 'current');
  assert.equal(c.built(), '2');
  assert.deepEqual(heavy.list, []);
});

test("the owner's edits and commits are never overwritten, and the owner is told once", async () => {
  const edited = setup();
  await edited.look();
  fs.writeFileSync(path.join(edited.folder, 'game.txt'), 'mine');
  edited.push('new', 'other.txt');
  assert.equal(await edited.look(), 'current'); // the edit is not in the way
  edited.push('2');
  assert.equal(await edited.look(), 'failed');
  await edited.look();
  assert.equal(edited.game(), 'mine');
  assert.deepEqual(edited.failures, ['failed']);

  const apart = setup();
  await apart.look();
  git(apart.folder, 'config', 'user.name', 'A');
  commit(apart.folder, 'mine.txt', 'x');
  assert.equal(await apart.look(), 'current'); // only ahead: nothing to take, and not built
  assert.equal(apart.built(), '1');
  apart.push('2');
  assert.equal(await apart.look(), 'failed');
  assert.match(apart.copies.status.f.text, /1 commits are only here, 1 only there/);
  assert.equal(apart.game(), '1');
});

test('a failed build waits for a new commit or the button, and keeps its log', async () => {
  const c = setup('node -e "console.log(\'no compiler\'); fs.appendFileSync(\'../built\', \'x\'); process.exit(3)"');
  assert.equal(await c.look(), 'broken');
  assert.equal(await c.look(), 'broken');
  assert.equal(c.built(), 'x');
  assert.deepEqual(c.failures, ['broken']);
  assert.match(c.copies.log('f'), /no compiler/);
  await c.copies.now('f');
  assert.equal(c.built(), 'xx');
  c.push('2');
  await c.look();
  assert.equal(c.built(), 'xxx');
  // Pressed while a check is on: that one may be past the copy, so another follows at once.
  c.copies.at = 0;
  const looking = c.copies.check();
  c.copies.now('f');
  assert.equal(c.copies.status.f.state, 'checking');
  await looking;
  await new Promise((done) => c.runner.once('copies-done', done));
  assert.equal(c.copies.status.f.state, 'broken');
  assert.ok(c.built().length > 3);
});

test('turning a copy off ends its build, which is made anew later', async () => {
  const c = setup('node -e "setTimeout(() => {}, 60000)"');
  const looking = c.look();
  while (!c.copies.building?.child) await new Promise((r) => setTimeout(r, 20));
  assert.ok(c.copies.busy());
  c.settings.copies.f.on = false;
  c.copies.check();
  assert.equal(await looking, 'stopped');
  assert.deepEqual(c.runner.state.copies.f, {});
  Object.assign(c.settings.copies.f, { on: true, build: BUILD });
  assert.equal(await c.look(), 'current');
});

test('a server out of reach is not a failure of the copy', async () => {
  const c = setup();
  git(c.folder, 'remote', 'set-url', 'origin', path.join(dir, 'nowhere'));
  assert.equal(await c.look(), 'offline');
  assert.deepEqual(c.failures, []);
});

test('the editor is told from its helpers on every system', () => {
  assert.ok(isEditor('/bin/zsh\n/Users/Shared/Epic Games/UE_5.9/Engine/Binaries/Mac/UnrealEditor.app/Contents/MacOS/UnrealEditor'));
  assert.ok(isEditor('"UnrealEditor.exe","9120","Console","1","2,048,000 K"'));
  assert.ok(isEditor('UnrealEditor-Cmd'));
  assert.ok(!isEditor('/Applications/UnrealEditorServices.app/Contents/MacOS/UnrealEditorServices\n/x/ZenServer'));
});
