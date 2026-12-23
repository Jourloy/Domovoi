const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-mainline-')));
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? { app: { getPath: () => dir }, safeStorage: {} } : load(name, ...rest));
const { look, unlanded } = require('../src/mainline');
after(() => fs.rmSync(dir, { recursive: true }));

const person = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'A', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'A', GIT_COMMITTER_EMAIL: 'a@example.com' };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: person, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
const commit = (cwd, file, text) => {
  fs.writeFileSync(path.join(cwd, file), text);
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-q', '-m', `${file} ${text}`);
  return git(cwd, 'rev-parse', 'HEAD');
};

// Two computers with copies of one server, whose main branch has a name of its own.
let n = 0;
function setup() {
  const root = path.join(dir, String(++n));
  const [server, mac, pc] = ['server', 'mac', 'pc'].map((x) => path.join(root, x));
  fs.mkdirSync(root);
  git(root, 'init', '-q', '--bare', '-b', 'trunk', server);
  git(root, 'clone', '-q', server, mac);
  commit(mac, 'game.txt', '1');
  git(mac, 'push', '-q', 'origin', 'HEAD:trunk');
  git(mac, 'fetch', '-q');
  git(root, 'clone', '-q', server, pc);
  return { server, mac, pc, left: async (...shas) => (await unlanded(mac, shas)).left };
}

test('a look brings what others have pushed and leaves the folder alone', async () => {
  const { mac, pc } = setup();
  commit(pc, 'game.txt', '2');
  git(pc, 'push', '-q', 'origin', 'HEAD:trunk');
  const now = await look(mac);
  assert.deepEqual([now.main, now.branch, now.error], ['origin/trunk', 'trunk', '']);
  assert.match(now.commit, /game\.txt 2$/);
  assert.equal(fs.readFileSync(path.join(mac, 'game.txt'), 'utf8'), '1');
  assert.equal(git(mac, 'status', '--porcelain'), '');
});

test('a server out of reach is told, with what was known before', async () => {
  const { server, mac } = setup();
  git(mac, 'remote', 'set-head', 'origin', 'trunk');
  fs.renameSync(server, `${server}-away`);
  const now = await look(mac);
  assert.ok(now.error);
  assert.match(now.commit, /game\.txt 1$/);
});

test('only what is left outside the main branch of the server is missing, one commit for a line of work', async () => {
  const { mac, left } = setup();
  const start = git(mac, 'rev-parse', 'HEAD');
  const tree = `${mac}-fix`;
  git(mac, 'worktree', 'add', '-q', '--detach', tree);
  const first = commit(tree, 'pig.txt', 'a');
  const second = commit(tree, 'pig.txt', 'b');
  assert.deepEqual(await left(first, second), [second], 'a worktree without a branch counts');
  git(mac, 'merge', '-q', '--ff-only', second);
  assert.deepEqual(await left(first, second), [second], 'the local main branch is not the one on the server');
  git(mac, 'push', '-q', 'origin', 'HEAD:trunk');
  assert.deepEqual(await left(start, first, second), []);
  assert.deepEqual(await left('1'.repeat(40)), [], 'a commit of another repository');
});

test('a branch squashed on the server by somebody else has landed, one rebased away or removed is forgotten', async () => {
  const { mac, pc, left } = setup();
  git(mac, 'checkout', '-q', '-b', 'fix');
  const first = commit(mac, 'pig.txt', 'a');
  const second = commit(mac, 'cow.txt', 'b');
  git(mac, 'push', '-q', 'origin', 'fix');
  assert.deepEqual(await left(first, second), [second]);
  commit(pc, 'game.txt', '2');
  git(pc, 'fetch', '-q');
  git(pc, 'merge', '-q', '--squash', 'origin/fix');
  git(pc, 'commit', '-q', '-m', 'Animals');
  git(pc, 'push', '-q', 'origin', 'HEAD:trunk');
  assert.deepEqual(await left(first, second), [], 'the server is asked before anything is called missing');

  git(mac, 'checkout', '-q', '-b', 'try');
  const tried = commit(mac, 'try.txt', 'x');
  assert.deepEqual(await left(tried), [tried]);
  git(mac, 'checkout', '-q', 'fix');
  git(mac, 'branch', '-q', '-D', 'try');
  assert.deepEqual(await left(tried), []);
});

test('a change the server has moved past in another way is still missing', async () => {
  const { mac, pc, left } = setup();
  git(mac, 'checkout', '-q', '-b', 'fix');
  const mine = commit(mac, 'game.txt', 'mine');
  commit(pc, 'game.txt', 'theirs');
  git(pc, 'push', '-q', 'origin', 'HEAD:trunk');
  assert.deepEqual(await left(mine), [mine]);
});
