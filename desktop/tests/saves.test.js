const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-saves-')));
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? { app: { getPath: () => dir }, safeStorage: {} } : load(name, ...rest));
const saves = require('../src/saves');
after(() => fs.rmSync(dir, { recursive: true }));

const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
const commit = (cwd, file, text) => {
  fs.writeFileSync(path.join(cwd, file), text);
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-q', '-m', `${file} ${text}`);
  return git(cwd, 'rev-parse', 'HEAD');
};
let n = 0;
function setup() {
  const root = path.join(dir, String(++n));
  fs.mkdirSync(root);
  git(root, 'init', '-q', '--bare', '-b', 'main', 'server');
  const [mac, pc] = ['mac', 'pc'].map((name) => {
    git(root, 'clone', '-q', 'server', name);
    const cwd = path.join(root, name);
    git(cwd, 'config', 'user.name', name);
    git(cwd, 'config', 'user.email', `${name}@example.com`);
    if (name === 'mac') {
      commit(cwd, 'game.txt', '1');
      git(cwd, 'push', '-q', 'origin', 'HEAD:main');
    }
    git(cwd, 'remote', 'set-head', 'origin', '-a');
    return cwd;
  });
  return { server: path.join(root, 'server'), mac, pc };
}
const none = () => ({ own: [], refs: {} });
const put = async (folder, known, ...made) => {
  await saves.add(folder, known, made);
  known.refs = await saves.save(folder, 'DOM-1', known);
};
const kept = (server) => git(server, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/domovoi');

test('commits are saved apart from branches, go on elsewhere and leave the server once they are in main', async () => {
  const { server, mac, pc } = setup();
  const known = none();
  // A hook of the folder is not run, nor is a tag sent.
  fs.writeFileSync(path.join(mac, '.git/hooks/pre-push'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  git(mac, 'config', 'push.followTags', 'true');
  git(mac, 'switch', '-q', '-c', 'pig');
  const first = commit(mac, 'pig.txt', 'a');
  git(mac, 'tag', '-a', 'v1', '-m', 'v1');
  await put(mac, known, first);
  const second = commit(mac, 'pig.txt', 'b');
  await put(mac, known, second);
  assert.equal(kept(server), `refs/domovoi/DOM-1/1 ${second}`);
  assert.equal(git(server, 'for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/tags'), 'refs/heads/main');
  assert.equal((await saves.bring(mac, 'DOM-1', known)).changed, false, 'its own');

  const there = await saves.bring(pc, 'DOM-1');
  assert.deepEqual([there.left, there.changed], [[{ sha: second, subject: 'pig.txt b' }], true]);
  commit(pc, 'cow.txt', 'c');
  git(pc, 'push', '-q', 'origin', 'HEAD:main');
  git(pc, 'switch', '-q', '-c', 'mine', second);
  git(pc, 'rebase', '-q', 'origin/main');
  const rebased = git(pc, 'rev-parse', 'HEAD');
  await put(pc, there);
  assert.equal(kept(server), `refs/domovoi/DOM-1/1 ${rebased}`, 'a rebase is still the same work');

  const third = commit(mac, 'pig.txt', 'late');
  await assert.rejects(put(mac, known, third), 'the other computer has it now');
  assert.equal(kept(server), `refs/domovoi/DOM-1/1 ${rebased}`);

  git(pc, 'push', '-q', 'origin', 'HEAD:main');
  await put(pc, there);
  assert.equal(kept(server), '');
  assert.deepEqual((await saves.bring(mac, 'DOM-1', known)).left, []);
});

test('several lines of work are all saved, other people\'s commits and other repositories are not', async () => {
  const { server, mac } = setup();
  const known = none();
  git(mac, 'switch', '-q', '-c', 'pig');
  const pig = commit(mac, 'pig.txt', 'a');
  git(mac, 'switch', '-q', '-c', 'cow', 'main');
  const cow = commit(mac, 'cow.txt', 'a');
  await put(mac, known, pig, cow);
  assert.deepEqual(Object.values(known.refs).sort(), [pig, cow].sort());
  await assert.rejects(put(mac, known, '1'.repeat(40)), /another repository/);

  git(mac, 'branch', '-q', '-D', 'pig');
  git(mac, 'switch', '-q', 'main');
  git(mac, 'branch', '-q', '-D', 'cow');
  const secret = commit(mac, 'plan.txt', 'kept back');
  const mine = commit(mac, 'hen.txt', 'a');
  await assert.rejects(put(mac, known, mine), new RegExp(`not of this issue: ${secret.slice(0, 7)}`));
  assert.doesNotMatch(kept(server), new RegExp(mine));
});

test('large files go with the commits', { skip: spawnSync('git', ['lfs', 'version']).status !== 0 }, async () => {
  const { server, mac, pc } = setup();
  for (const cwd of [mac, pc]) git(cwd, 'lfs', 'install', '--local');
  git(mac, 'lfs', 'track', '*.bin');
  git(mac, 'switch', '-q', '-c', 'pig');
  await put(mac, none(), commit(mac, 'pig.bin', 'heavy'));
  assert.ok(fs.existsSync(path.join(server, 'lfs/objects')));
  const { left } = await saves.bring(pc, 'DOM-1');
  fs.renameSync(server, `${server}-away`);
  git(pc, 'switch', '-q', '--detach', left[0].sha);
  assert.equal(fs.readFileSync(path.join(pc, 'pig.bin'), 'utf8'), 'heavy');
});
