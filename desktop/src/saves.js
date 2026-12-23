// The commits of an issue that is not finished yet, kept on the git server for a project several computers share, so that
// another one goes on from them when this one is switched off or breaks (docs/api.md, "Taking over from a computer that is
// away"). They are not branches: the refs `refs/domovoi/DOM-12/1` start no checks or deployments and are seen by nobody who
// does not ask for them. What has not been committed stays here.
const { gitIn, nameOf, everywhere, unmerged } = require('./mainline');

const PUSH_MS = 10 * 60_000; // a game may have a lot to send
// A rebase makes other commits of the same changes: what stays is the author, the time and the subject.
const KEY = '%at %ae %s';

const lines = (text) => text.split('\n').filter(Boolean);
const prefix = (issue) => `refs/domovoi/${issue}/`;
const same = (a, b) => Object.keys({ ...a, ...b }).every((name) => a[name] === b[name]);
const open = (folder, signal) => gitIn(folder, { timeout: PUSH_MS, signal });

// ref → commit.
async function read(git, issue) {
  return Object.fromEntries(lines(await git('ls-remote', 'origin', `${prefix(issue)}*`)).map((l) => l.split('\t').reverse()));
}

// Large files are not in the commits themselves. The owner's hook sends them with a usual push; hooks are not run here.
async function large(git, action, commits) {
  for (const sha of commits) {
    if (await git('grep', '-l', 'filter=lfs', sha, '--', ':(glob)**/.gitattributes').catch(() => '')) await git('lfs', action, 'origin', sha);
  }
}

// Before a run: brings here what is saved. known: { own, refs }, what this computer has saved or seen last; own: the keys of the
// issue's commits. Resolves to the same as it is now; left: the saved commits to go on from, sha and subject; changed: another
// computer has saved them.
async function bring(folder, issue, known, signal) {
  const git = open(folder, signal);
  const refs = await read(git, issue);
  const { own = [] } = known ?? {};
  const changed = !same(refs, known?.refs ?? {});
  if (!Object.keys(refs).length) return { own, refs, left: [], changed };
  await git('fetch', '--quiet', '--no-tags', '--no-write-fetch-head', 'origin', ...Object.keys(refs));
  const main = await nameOf(git);
  const tips = await unmerged(git, main, Object.values(refs));
  if (!tips.length) return { own, refs, left: [], changed };
  await large(git, 'fetch', tips);
  const keys = lines(await git('log', '--no-merges', `--format=${KEY}`, ...tips, '--not', main));
  const left = await Promise.all(tips.map(async (sha) => ({ sha, subject: await git('log', '-1', '--format=%s', sha) })));
  return { own: [...new Set([...own, ...keys])], refs, left, changed };
}

// Adds the commits of a run to the issue's own.
async function add(folder, known, made) {
  if (!made.length) return;
  const found = lines(await open(folder)('log', '--no-walk=unsorted', '--ignore-missing', `--format=${KEY}`, ...made));
  known.own = [...new Set([...known.own, ...found])];
  if (found.length < made.length) throw new Error('some of them are in another repository');
}

// The issue's own commits that are not in the server's main branch, wherever they are here.
async function mine(folder, { own }) {
  if (!own.length) return [];
  const git = open(folder);
  const keys = new Set(own);
  const all = lines(await git('log', `--format=%H ${KEY}`, ...(await everywhere(git)), '--not', await nameOf(git)));
  return all.filter((l) => keys.has(l.slice(l.indexOf(' ') + 1))).map((l) => l.slice(0, l.indexOf(' ')));
}

// Makes the server have what is left of the issue here, and nothing once all of it is in the main branch. Resolves to the refs.
// It refuses to publish commits of anybody else, which the owner may have kept back, and to replace what another computer has
// saved since.
async function save(folder, issue, known) {
  const git = open(folder);
  const commits = await mine(folder, known);
  const tips = commits.length ? await unmerged(git, await nameOf(git), commits) : [];
  if (tips.length) {
    const own = new Set(known.own);
    const strange = lines(await git('log', '--no-merges', `--format=%h ${KEY}`, ...tips, '--not', '--remotes=origin')).find((l) => !own.has(l.slice(l.indexOf(' ') + 1)));
    if (strange) throw new Error(`their branch has a commit that is not of this issue: ${strange.split(' ')[0]}`);
  }
  const refs = Object.fromEntries(tips.map((sha, i) => [`${prefix(issue)}${i + 1}`, sha]));
  const names = Object.keys({ ...known.refs, ...refs }).filter((name) => refs[name] !== known.refs[name]);
  if (!names.length) return refs;
  await large(git, 'push', tips);
  const leases = names.map((name) => `--force-with-lease=${name}:${known.refs[name] ?? ''}`);
  try {
    // The hooks and settings of a usual push are not for this one: the agent can write to the folder.
    await git('-c', 'core.hooksPath=/dev/null', 'push', '--quiet', '--atomic', '--no-follow-tags', '--recurse-submodules=no', ...leases, 'origin', ...names.map((name) => `${refs[name] ?? ''}:${name}`));
  } catch (e) {
    if (!same(await read(git, issue), refs)) throw e; // else only the answer was lost
  }
  return refs;
}

module.exports = { bring, add, mine, save };
