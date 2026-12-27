const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-branches-')));
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? { app: { getPath: () => dir }, safeStorage: {} } : load(name, ...rest));
const { Branches } = require('../src/branches');
const store = require('../src/store');
after(() => fs.rmSync(dir, { recursive: true }));

let clock = Math.floor(Date.now() / 1000) - 100_000;
const git = (cwd, ...args) => {
  const date = `@${(clock += 60)} +0000`; // a minute between any two commits
  const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'A', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'A', GIT_COMMITTER_EMAIL: 'a@example.com', GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
  return execFileSync('git', args, { cwd, env, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
};
const commit = (cwd, file, text, message = `${file} ${text}`) => {
  fs.writeFileSync(path.join(cwd, file), text);
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-q', '-m', message);
  return git(cwd, 'rev-parse', 'HEAD');
};

let n = 0;
function setup() {
  const root = path.join(dir, String(++n));
  const [server, folder] = ['server', 'game'].map((x) => path.join(root, x));
  fs.mkdirSync(root);
  git(root, 'init', '-q', '--bare', '-b', 'main', server);
  git(root, 'clone', '-q', server, folder);
  commit(folder, 'game.txt', '1');
  git(folder, 'push', '-q', '-u', 'origin', 'HEAD:main');
  const project = { id: `p${n}`, folder, pushMain: true };
  const branches = new Branches({ state: { site: 'here' }, running: new Map() });
  const told = [];
  const site = { branches: async (id, report) => void told.push(report) };
  const look = async () => {
    const known = branches.known.get(project.id);
    if (known) Object.assign(known, { at: 0, serverAt: 0 });
    await branches.sync({ projects: { Game: project } }, site);
    return told.at(-1);
  };
  return { server, folder, project, told, look };
}
const ran = (issue, ...shas) => store.appendRun({ site: 'here', issue, commits: shas.map((sha) => ({ sha })) });
const subjects = (list) => list.map((c) => c.subject);

test('an open branch says how far it is from the main one and what is in the way', async () => {
  const { folder, look } = setup();
  git(folder, 'switch', '-q', '-c', 'rain');
  commit(folder, 'rain.txt', '1');
  commit(folder, 'game.txt', 'wet');
  git(folder, 'push', '-q', 'origin', 'rain');
  git(folder, 'switch', '-q', 'main');
  commit(folder, 'snow.txt', '1');
  git(folder, 'push', '-q');
  let [rain] = (await look()).branches;
  assert.deepEqual([rain.name, rain.server, rain.issue, rain.ahead, rain.behind, rain.conflicts], ['rain', true, null, 2, 1, []]);
  assert.deepEqual(subjects(rain.commits), ['game.txt wet', 'rain.txt 1']);
  assert.ok(rain.from < rain.commits[1].at);

  commit(folder, 'game.txt', 'dry');
  git(folder, 'push', '-q');
  [rain] = (await look()).branches;
  assert.deepEqual([rain.behind, rain.conflicts], [2, ['game.txt']]);
});

test('a branch only here is told of when it is of an issue, not when the owner keeps it', async () => {
  const { folder, look } = setup();
  for (const name of ['secret', 'fix-2', 'dom-7-snow', 'worktree-hail']) {
    git(folder, 'switch', '-q', '-c', name, 'main');
    const sha = commit(folder, `${name}.txt`, '1');
    if (name === 'worktree-hail') ran('DOM-8', sha);
  }
  const { branches } = await look();
  assert.deepEqual(branches.map((b) => [b.name, b.issue, b.server]).sort(), [['dom-7-snow', 'DOM-7', false], ['worktree-hail', 'DOM-8', false]]);
});

test('merged work is a line of its own, and the main branch taken into a branch is not', async () => {
  const { folder, look } = setup();
  git(folder, 'switch', '-q', '-c', 'rain');
  commit(folder, 'rain.txt', '1');
  commit(folder, 'rain.txt', '2');
  git(folder, 'switch', '-q', 'main');
  git(folder, 'merge', '-q', '--no-ff', 'rain');
  git(folder, 'tag', 'v1');
  git(folder, 'switch', '-q', '-c', 'snow');
  commit(folder, 'snow.txt', '1');
  git(folder, 'switch', '-q', 'main');
  commit(folder, 'sun.txt', '1');
  git(folder, 'switch', '-q', 'snow');
  git(folder, 'merge', '-q', 'main');
  git(folder, 'push', '-q', 'origin', 'snow:main');
  const report = await look();
  assert.deepEqual(report.branches, []);
  assert.deepEqual(report.merged.map((m) => [m.name, m.total, subjects(m.commits)]), [['rain', 2, ['rain.txt 2', 'rain.txt 1']]]);
  assert.deepEqual(subjects(report.commits), ["Merge branch 'main' into snow", 'sun.txt 1', 'snow.txt 1', "Merge branch 'rain'", 'game.txt 1']);
  assert.equal(report.commits.find((c) => c.tag)?.tag, 'v1');
  assert.ok(report.merged[0].from < report.merged[0].commits[1].at);
});

test('a branch squashed or removed on the server is not open', async () => {
  const { server, folder, look } = setup();
  for (const name of ['squashed', 'removed']) {
    git(folder, 'switch', '-q', '-c', name, 'main');
    commit(folder, `${name}.txt`, '1');
    git(folder, 'push', '-q', 'origin', name);
  }
  assert.equal((await look()).branches.length, 2);
  git(folder, 'switch', '-q', 'main');
  git(folder, 'merge', '-q', '--squash', 'squashed');
  git(folder, 'commit', '-q', '-m', 'Squashed');
  git(folder, 'push', '-q');
  git(server, 'branch', '-q', '-D', 'removed');
  assert.deepEqual((await look()).branches, []);
});

test('the main branch of the folder counts where work ends there, and the server is asked once it moves', async () => {
  const { server, folder, project, told, look } = setup();
  commit(folder, 'local.txt', '1');
  assert.deepEqual(subjects((await look()).commits), ['game.txt 1']);
  project.pushMain = false;
  assert.deepEqual(subjects((await look()).commits), ['local.txt 1', 'game.txt 1']);
  await look();
  assert.equal(told.length, 2, 'nothing new, nothing told');

  const other = `${folder}-other`;
  git(dir, 'clone', '-q', server, other);
  commit(other, 'other.txt', '1');
  git(other, 'push', '-q', 'origin', 'HEAD:side');
  assert.deepEqual((await look()).branches.map((b) => b.name), ['side']);
  fs.renameSync(server, `${server}-away`);
  assert.equal((await look()).reached, false);
  assert.equal(git(folder, 'status', '--porcelain'), '');
});

test('a folder that is not a repository is passed over', async () => {
  const { project, told, look } = setup();
  project.folder = fs.mkdtempSync(path.join(dir, 'plain-'));
  await look();
  assert.equal(told.length, 0);
});
