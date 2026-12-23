// The commits a run has made, for its outcome on the site. Git itself writes down what it did for the run
// (GIT_TRACE2_EVENT, one file a process): other agents and the owner commit to the same repositories meanwhile, and an
// agent may work in another repository, or in a worktree it removes afterwards, so comparing HEAD would not do.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const MAKES = ['commit', 'cherry-pick', 'revert', 'am'];
// The site takes at most this much of a run: 50 commits with 200 files together, long names cut.
const MAX_COMMITS = 50;
const MAX_FILES = 200;
const MAX_TEXT = 200;

const traceDir = (runDir) => path.join(runDir, 'git');

// The variables the agent's git gets.
function env(runDir) {
  fs.mkdirSync(traceDir(runDir), { recursive: true });
  return { GIT_TRACE2_EVENT: traceDir(runDir) };
}

// The folder may be the agent's own making: nothing its settings name is to be started outside the agent's sandbox.
const git = (cwd, ...args) =>
  new Promise((resolve, reject) =>
    execFile(
      'git',
      ['-c', 'core.fsmonitor=false', '-c', 'log.showSignature=false', ...args],
      { cwd, maxBuffer: 64 * 1024 * 1024, timeout: 30_000, windowsHide: true, env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0' } },
      (error, out) => (error ? reject(error) : resolve(out)),
    ),
  );

// What git did: { name, worktree, from, to } a process, times in seconds as commits have them.
function processes(runDir) {
  const dir = traceDir(runDir);
  return fs.readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    if (!fs.lstatSync(file).isFile()) return []; // the agent can write here: a link could point elsewhere
    const done = { name: '', worktree: '', from: 0, to: 0 };
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        continue; // the last line of a killed process
      }
      if (ev.event === 'cmd_name') done.name = ev.name;
      if (ev.event === 'def_repo') done.worktree = ev.worktree;
      const at = Math.floor(Date.parse(ev.time) / 1000);
      if (at) Object.assign(done, { from: done.from || at, to: at });
    }
    return done.worktree ? [done] : [];
  });
}

const clip = (text) => ([...text].length > MAX_TEXT ? `${[...text].slice(0, MAX_TEXT - 1).join('')}…` : text).toWellFormed();
const clipPath = (text) => ([...text].length > MAX_TEXT ? `…${[...text].slice(1 - MAX_TEXT).join('')}` : text).toWellFormed();

// `git log -z --numstat` with the fields of FORMAT: a renamed file comes as an empty path, then the old and the new one.
const FORMAT = '%x01%H%x00%at%x00%ct%x00%s%x00';
function parse(out) {
  return out.split('\x01').slice(1).map((text) => {
    const [sha, authored, committed, subject, ...rest] = text.split('\0');
    const files = [];
    for (let i = 0; i < rest.length; i++) {
      const stat = rest[i].match(/^\n?(\d+|-)\t(\d+|-)\t([^]*)$/);
      if (!stat) continue;
      const lines = (n) => (n === '-' ? null : Number(n)); // null: not a text
      files.push({ path: stat[3] || rest[(i += 2)], added: lines(stat[1]), deleted: lines(stat[2]) });
    }
    return { sha, authored: Number(authored), committed: Number(committed), subject, files };
  });
}

// The page of a repository on GitHub; the address of a remote may carry a password, which stays here.
function webPage(remote) {
  const [, name] = remote.trim().match(/^(?:https:\/\/(?:[^@/]+@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i) ?? [];
  return name ? `https://github.com/${name}` : null;
}

// The commits of the run that are still there at its end, the oldest first; undefined when git wrote nothing down, so it
// is not known. folder: where the run worked.
async function made(runDir, folder) {
  const all = processes(runDir);
  if (!all.length) return;
  const makers = all.filter((p) => MAKES.includes(p.name));
  if (!makers.length) return [];
  const repos = new Map(); // the common folder of a repository's worktrees → one of them
  const repoOf = new Map(); // worktree → that folder
  for (const worktree of new Set([...all.map((p) => p.worktree), folder])) {
    if (!fs.existsSync(worktree)) continue; // removed since: its commits are looked for in all the others
    const common = (await git(worktree, 'rev-parse', '--path-format=absolute', '--git-common-dir').catch(() => '')).trim();
    if (!common) continue;
    repos.set(common, worktree);
    repoOf.set(worktree, common);
  }
  const since = `--since=${new Date((Math.min(...makers.map((p) => p.from)) - 1) * 1000).toISOString()}`;
  const found = new Map();
  for (const [common, worktree] of repos) {
    const here = makers.filter((p) => (repoOf.get(p.worktree) ?? common) === common);
    if (!here.length) continue;
    const log = parse(await git(worktree, 'log', '--reverse', '--exclude=refs/stash', '--all', '--no-merges', since, '-z', '--numstat', '-M', '--no-ext-diff', '--no-textconv', `--format=${FORMAT}`));
    const mine = new Set();
    for (const p of here.sort((a, b) => a.from - b.from)) {
      // A rebase, by anybody, gives a commit a new time and keeps the author's.
      const at = (c) => [c.committed, c.authored].filter((t) => t >= p.from && t <= p.to);
      const fits = log.filter((c) => at(c).length && !mine.has(c)).sort((a, b) => Math.min(...at(a)) - Math.min(...at(b)));
      // `git commit` takes its time as it starts and makes one commit: later ones are of others, made while its hooks ran.
      for (const c of p.name === 'commit' ? fits.slice(0, 1) : fits) mine.add(c);
    }
    if (!mine.size) continue;
    const page = webPage(await git(worktree, 'config', '--get', 'remote.origin.url').catch(() => ''));
    const pushed = new Set(page && (await git(worktree, 'log', '--remotes=origin', since, '--format=%H')).split('\n'));
    const repo = path.basename(path.basename(common) === '.git' ? path.dirname(common) : common, '.git');
    for (const c of mine) found.set(c.sha, { ...c, repo, url: pushed.has(c.sha) ? `${page}/commit/${c.sha}` : null });
  }
  const sum = (files, key) => files.reduce((total, f) => total + (f[key] ?? 0), 0);
  let room = MAX_FILES;
  return [...found.values()]
    .sort((a, b) => a.committed - b.committed)
    .slice(-MAX_COMMITS)
    .map(({ repo, sha, subject, url, files }) => {
      const shown = files.slice(0, room);
      room -= shown.length;
      return { repo: clip(repo), sha, subject: clip(subject), url, fileCount: files.length, added: sum(files, 'added'), deleted: sum(files, 'deleted'), files: shown.map((f) => ({ ...f, path: clipPath(f.path) })) };
    });
}

module.exports = { env, made };
