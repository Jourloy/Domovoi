const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');
const commits = require('../src/commits');

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-commits-')));
after(() => fs.rmSync(dir, { recursive: true }));
const person = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'A', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'A', GIT_COMMITTER_EMAIL: 'a@example.com' };
const git = (env, cwd, ...args) => execFileSync('git', args, { cwd, env: { ...person, ...env }, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
const repo = (name) => {
  const cwd = path.join(dir, name);
  fs.mkdirSync(cwd);
  git({}, cwd, 'init', '-q', '-b', 'main');
  return cwd;
};
const commit = (env, cwd, file, text, subject, ...args) => {
  fs.writeFileSync(path.join(cwd, file), text);
  git(env, cwd, 'add', '-A');
  git(env, cwd, 'commit', '-q', '-m', subject, ...args);
};
// Commits of others are a minute away: a commit has its time in whole seconds.
const at = (seconds) => {
  const date = `@${Math.floor(Date.now() / 1000) + seconds} +0000`;
  return { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
};
const run = (name) => {
  const runDir = path.join(dir, `run-${name}`);
  return { runDir, env: commits.env(runDir) };
};

test('a run has its own commits only, also from a removed worktree and another repository', async () => {
  const main = repo('farm');
  const other = repo('site');
  commit(at(-60), main, 'old.txt', 'one\ntwo\nthree\n', 'Before the run');
  const { runDir, env } = run('own');
  const tree = path.join(dir, 'tree');
  git(env, main, 'worktree', 'add', '-q', '-b', 'fix', tree);
  commit(env, tree, 'свинья.txt', 'a\nb\n', 'Draft');
  commit(env, tree, 'свинья.txt', 'a\nb\nc\n', 'Add a pig', '--amend');
  fs.renameSync(path.join(tree, 'old.txt'), path.join(tree, 'new.txt'));
  fs.writeFileSync(path.join(tree, 'pig.bin'), Buffer.from([0, 1, 2]));
  git(env, tree, 'add', '-A');
  git(env, tree, 'commit', '-q', '-m', 'Rename a file');
  commit(at(60), main, 'owner.txt', 'x\n', 'The owner meanwhile');
  git(env, tree, 'rebase', '-q', 'main');
  git(env, main, 'merge', '-q', '--ff-only', 'fix');
  git(env, main, 'worktree', 'remove', tree);
  git(env, main, 'branch', '-d', 'fix');
  commit(env, other, 'page.html', 'x\n', 'Show the pig');

  const list = await commits.made(runDir, main);
  const of = (subject) => list.find((c) => c.subject === subject);
  assert.deepEqual(list.map((c) => c.subject).sort(), ['Add a pig', 'Rename a file', 'Show the pig']);
  assert.deepEqual([of('Add a pig').repo, of('Show the pig').repo], ['farm', 'site']);
  assert.deepEqual(of('Add a pig').files, [{ path: 'свинья.txt', added: 3, deleted: 0 }]);
  assert.deepEqual(of('Rename a file').files, [{ path: 'new.txt', added: 0, deleted: 0 }, { path: 'pig.bin', added: null, deleted: null }]);
  assert.equal(git({}, main, 'rev-parse', 'main'), of('Rename a file').sha);
  assert.ok(list.every((c) => c.url === null));
});

test('a commit links to GitHub once it is pushed, without the password of the remote', async () => {
  const main = repo('pushed');
  git({}, main, 'remote', 'add', 'origin', 'https://me:secret@github.com/acme/farm.git');
  const { runDir, env } = run('pushed');
  commit(env, main, 'a', 'a\n', 'Pushed');
  const sha = git({}, main, 'rev-parse', 'HEAD');
  git({}, main, 'update-ref', 'refs/remotes/origin/main', sha);
  commit(env, main, 'b', 'b\n', 'Still here');
  const list = await commits.made(runDir, main);
  assert.deepEqual(Object.fromEntries(list.map((c) => [c.subject, c.url])), { Pushed: `https://github.com/acme/farm/commit/${sha}`, 'Still here': null });
});

test('a slow hook does not add the commits others make while it runs', { skip: process.platform === 'win32' }, async () => {
  const main = repo('hook');
  commit({ ...at(-60) }, main, 'a', 'a\n', 'Before');
  const tree = path.join(dir, 'hook-owner');
  git({}, main, 'worktree', 'add', '-q', '-b', 'owner', tree);
  // Stands for the owner, who commits in a worktree of their own a second and more after the agent has started.
  fs.writeFileSync(path.join(main, '.git/hooks/pre-commit'), `#!/bin/sh\nsleep 1.1\nunset GIT_TRACE2_EVENT GIT_INDEX_FILE GIT_DIR GIT_AUTHOR_DATE\ncd ${tree} && echo x > x && git add x && git commit -q --no-verify -m Owner\n`, { mode: 0o755 });
  const { runDir, env } = run('hook');
  commit(env, main, 'b', 'b\n', 'Agent');
  assert.equal(git({}, tree, 'log', '-1', '--format=%s'), 'Owner');
  assert.deepEqual((await commits.made(runDir, main)).map((c) => c.subject), ['Agent']);
});

test('a large run is cut to what the site takes and keeps its totals, one without git is not known', async () => {
  const main = repo('large');
  const { runDir, env } = run('large');
  for (let i = 0; i < 250; i++) fs.writeFileSync(path.join(main, `${i}`.padStart(220, 'x')), 'x\n');
  git(env, main, 'add', '-A');
  git(env, main, 'commit', '-q', '-m', 'Many '.repeat(60));
  const [c] = await commits.made(runDir, main);
  assert.deepEqual([c.fileCount, c.added, c.files.length, c.files[0].path.length, c.subject.length], [250, 250, 200, 200, 200]);
  assert.equal(await commits.made(run('none').runDir, main), undefined);
  const idle = run('idle');
  git(idle.env, main, 'status');
  assert.deepEqual(await commits.made(idle.runDir, main), []);
});
