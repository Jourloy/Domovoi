// The main branch on the server, for projects whose work is finished only once it is there (`pushMain` on the site): several
// computers may work on such a project, and the server is the one place they share. Here it is read and compared; agents
// push to it themselves, with the owner's access and under the mode the owner gave them. What is not finished: saves.js.
const { run } = require('./copies');

const START_MS = 10 * 60_000; // before a run: a game may bring a lot
const CHECK_MS = 45_000; // while the agent waits for the answer of its command, which it does for 90 seconds

const gitIn = (cwd, options) => (...args) =>
  run('git', ['-c', 'core.fsmonitor=false', ...args], { cwd, env: { ...process.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0' }, ...options });

// origin/main, or whatever the server calls it.
async function nameOf(git) {
  const known = await git('symbolic-ref', '--short', '--quiet', 'refs/remotes/origin/HEAD').catch(() => '');
  if (known) return known;
  const told = await git('ls-remote', '--symref', 'origin', 'HEAD').catch((e) => {
    throw new Error(`Could not find the main branch on the server “origin”: ${e.message}`);
  });
  const name = told.match(/^ref: refs\/heads\/(\S+)/)?.[1];
  if (!name) throw new Error('The server “origin” has no main branch');
  return `origin/${name}`;
}

// Fetches before a run. The folder itself is not touched. error: why what is known here may be old.
async function look(folder, signal) {
  const git = gitIn(folder, { timeout: START_MS, signal });
  const error = await git('fetch', '--quiet', 'origin').then(() => '', (e) => e.message);
  const main = await nameOf(git);
  return { main, branch: main.slice('origin/'.length), commit: await git('log', '-1', '--format=%h %s', main), error };
}

// All that the branches and worktrees of the repository have, for `git log` and `git rev-list`.
async function everywhere(git) {
  const heads = [...(await git('worktree', 'list', '--porcelain')).matchAll(/^HEAD (\w+)$/gm)].map((m) => m[1]).filter((sha) => !/^0+$/.test(sha));
  return ['--exclude=refs/stash', '--all', ...heads];
}

// Which of these commits still have to get to main, the last one of each line of work. Commits of other repositories and those
// left behind by a rebase or a removed branch do not count.
async function missing(git, main, shas) {
  const outside = new Set((await git('rev-list', ...(await everywhere(git)), '--not', main)).split('\n'));
  const left = shas.filter((sha) => outside.has(sha));
  return left.length ? unmerged(git, main, left) : [];
}

// The last commits of each line of work that main does not have. A squash or a rebase on the server makes other commits of the
// same changes, so what counts is whether merging would change anything.
async function unmerged(git, main, shas) {
  const tips = (await git('merge-base', '--independent', ...shas)).split('\n');
  const tree = await git('rev-parse', `${main}^{tree}`);
  const merged = await Promise.all(tips.map((sha) => git('merge-tree', '--write-tree', main, sha).catch(() => '')));
  return tips.filter((_, i) => merged[i].split('\n')[0] !== tree);
}

// The same, asking the server only when something seems to be missing: a push from here is known here already.
async function unlanded(folder, shas) {
  if (!shas.length) return { main: '', left: [] };
  const git = gitIn(folder, { timeout: CHECK_MS });
  const main = await nameOf(git);
  let left = await missing(git, main, shas);
  if (left.length && (await git('fetch', '--quiet', 'origin').then(() => true, () => false))) left = await missing(git, main, left);
  return { main, left };
}

module.exports = { look, unlanded, gitIn, nameOf, everywhere, unmerged };
