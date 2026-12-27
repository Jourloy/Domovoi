// The branches of projects for the site (docs/api.md, "Branches"): what is open, how far it is from the main branch, and how the
// work got there. They are read from the project's folder: nothing in it changes but what git knows of the server. The site
// gets names of branches and subjects of commits. A branch the owner keeps to themselves, not on the server and not of an
// issue, is not told of.
const { execFile } = require('child_process');
const store = require('./store');

const LOOK_MS = 30_000; // the folder is looked at this often,
const SERVER_MS = 5 * 60_000; // and the server this often
const GIT_MS = 10 * 60_000; // a game may bring a lot
const DAYS = [90, 30, 14, 7, 2]; // the longest history that fits
const REPORT_BYTES = 200_000; // the site's proxy takes 256 KB at a time
const OPEN = 30; // branches, those changed last
const SHOWN = 30; // commits of one branch
const FILES = 20; // that cannot be merged

const cut = (text, n) => [...String(text)].slice(0, n).join('').toWellFormed();
const lines = (text) => text.split('\n').filter(Boolean);
const time = (seconds) => new Date(Number(seconds) * 1000).toISOString();

// codes: exit codes that are answers as well.
const gitIn = (cwd) => (args, { codes = [0], env } = {}) =>
  new Promise((resolve, reject) =>
    execFile(
      'git',
      ['-c', 'core.fsmonitor=false', '-c', 'log.showSignature=false', ...args],
      { cwd, maxBuffer: 64 * 1024 * 1024, timeout: GIT_MS, windowsHide: true, env: { ...process.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', ...env } },
      (error, out) => (error && !codes.includes(error.code) ? reject(error) : resolve(out)),
    ),
  );

const FORMAT = '--format=%H%x00%P%x00%at%x00%ct%x00%s';
const parse = (out) =>
  lines(out).map((line) => {
    const [sha, parents, authored, committed, subject = ''] = line.split('\0');
    return { sha, parents: parents.split(' ').filter(Boolean), authored: Number(authored), committed: Number(committed), subject };
  });
// A rebase gives commits a new time all at once: when the work was done is the author's.
const shown = (c) => ({ sha: c.sha, at: time(c.authored), subject: cut(c.subject, 120) });

// What a merge has brought, by the words git and the servers write; null when they are somebody's own.
const mergedName = (subject) => subject.match(/^Merge (?:remote-tracking )?branch '(?:origin\/)?([^']+)'/)?.[1] ?? subject.match(/^Merge pull request #\d+ from [^/\s]+\/(\S+)/)?.[1] ?? null;

// The history of the main branch: its own commits, and those that came with each merge, all from new to old.
// log: its commits as `git log` gives them; main: its name.
function history(log, main) {
  const known = new Map(log.map((c) => [c.sha, c]));
  const line = [];
  for (let c = log[0]; c; c = known.get(c.parents[0])) line.push(c);
  const seen = new Set();
  const own = [];
  const merged = [];
  for (const c of line.reverse()) {
    own.push(c);
    seen.add(c.sha);
    const side = [];
    let from = null; // the newest commit of the main branch the work began at
    for (const left = c.parents.slice(1); left.length; ) {
      const next = known.get(left.pop());
      if (!next) continue; // older than what is read
      if (seen.has(next.sha)) {
        if (!side.includes(next) && !(from?.committed > next.committed)) from = next;
        continue;
      }
      seen.add(next.sha);
      side.push(next);
      left.push(...next.parents);
    }
    const commits = side.filter((x) => x.parents.length < 2).sort((a, b) => b.committed - a.committed);
    if (!commits.length) continue;
    const name = mergedName(c.subject);
    // The branch took the main one in and then became it: these were in the main one before.
    if (name === main) own.push(...commits);
    else merged.push({ name: cut(name ?? c.subject, 200), sha: c.sha, at: time(c.committed), from: from && time(from.committed), total: commits.length, commits: commits.slice(0, SHOWN).map(shown) });
  }
  return { own: own.sort((a, b) => b.committed - a.committed), merged: merged.reverse() };
}

class Branches {
  constructor(runner) {
    this.runner = runner;
    this.known = new Map(); // project id → { at, serverAt, reached, heads, told }: when it was looked at, what the site was told of
    this.compared = new Map(); // two commits → what merging them would do: it never changes
  }

  // Follows every check. One round at a time, and nothing waits for it: a server may be slow.
  async sync(s, site) {
    if (this.busy) return;
    this.busy = true;
    try {
      const runs = {}; // read once a round, if at all
      for (const p of Object.values(s.projects)) if (p.folder) await this.look(p, site, runs).catch(() => {}); // not a repository, or the site is away
    } finally {
      this.busy = false;
    }
  }

  async look(p, site, runs) {
    const known = this.known.get(p.id) ?? { at: 0, serverAt: 0, reached: true, heads: null, told: '' };
    this.known.set(p.id, known);
    if (Date.now() - known.at < LOOK_MS) return;
    known.at = Date.now();
    const git = gitIn(p.folder);
    const remote = lines(await git(['remote'])).includes('origin');
    if (remote && Date.now() - known.serverAt > SERVER_MS) {
      known.serverAt = Date.now();
      await this.server(git, known).then(() => (known.reached = true), () => (known.reached = false));
    }
    const refs = (await git(['for-each-ref', '--sort=-committerdate', '--format=%(refname)%00%(objectname)%00%(*objectname)', 'refs/heads', 'refs/remotes/origin', 'refs/tags']))
      .split('\n').filter(Boolean).map((line) => line.split('\0'));
    runs.list ??= this.issues();
    const state = JSON.stringify([p.folder, p.pushMain, known.reached, known.heads, refs, runs.list.of.size, String(runs.list.name)]);
    if (state === known.state) return;
    const report = await this.read(git, p, known, refs, runs.list);
    if (!report) return;
    const text = JSON.stringify(report);
    if (text !== known.told) await site.branches(p.id, report);
    Object.assign(known, { state, told: text });
  }

  // Which branches the server has now: git here keeps those removed there. Fetches when something has moved.
  async server(git, known) {
    const found = await git(['ls-remote', '--symref', 'origin', 'HEAD', 'refs/heads/*']);
    if (found !== known.found) await git(['fetch', '--quiet', '--no-write-fetch-head', 'origin']);
    known.found = found;
    known.main = found.match(/^ref: refs\/heads\/(\S+)\tHEAD$/m)?.[1] ?? null;
    known.heads = [...found.matchAll(/^\w+\trefs\/heads\/(\S+)$/gm)].map((m) => m[1]);
  }

  // Commits of issues made on this computer, and how names of issues look here.
  issues() {
    const { runner } = this;
    const runs = store.readRuns().filter((r) => r.site === runner.state.site);
    const id = (name) => name.match(/^[A-Z][A-Z0-9]*-\d+/)?.[0];
    const of = new Map(runs.flatMap((r) => (id(r.issue) ? (r.commits ?? []).map((c) => [c.sha, id(r.issue)]) : [])));
    const keys = [...new Set([...runs.map((r) => r.issue), ...runner.running.keys()].map(id).filter(Boolean).map((x) => x.split('-')[0]))];
    return { of, name: keys.length ? new RegExp(`(?:^|[^a-z0-9])((?:${keys.join('|')})-\\d+)(?!\\d)`, 'i') : null };
  }

  async read(git, p, known, refs, issues) {
    const local = new Map(refs.filter(([ref]) => ref.startsWith('refs/heads/')).map(([ref, sha]) => [ref.slice('refs/heads/'.length), sha]));
    const remote = new Map(
      refs.filter(([ref]) => ref.startsWith('refs/remotes/origin/') && !ref.endsWith('/HEAD')).map(([ref, sha]) => [ref.slice('refs/remotes/origin/'.length), sha]).filter(([name]) => !known.heads || known.heads.includes(name)),
    );
    const head = async () => (await git(['symbolic-ref', '--short', '--quiet', 'refs/remotes/origin/HEAD']).catch(() => '')).trim().slice('origin/'.length);
    const main = known.main || (await head()) || ['main', 'master'].find((name) => remote.has(name) || local.has(name)) || (await git(['branch', '--show-current'])).trim();
    // Where work ends in the folder, its main branch may be ahead of the server's.
    let tip = remote.get(main) ?? local.get(main);
    if (!tip) return null;
    if (!p.pushMain && local.has(main) && local.get(main) !== tip && !(await this.holds(git, tip, local.get(main)))) tip = local.get(main);

    const tags = new Map();
    for (const [ref, sha, target] of refs) if (ref.startsWith('refs/tags/')) tags.set(target || sha, ref.slice('refs/tags/'.length));
    const open = [];
    // Those changed last go first.
    for (const name of new Set(refs.map(([ref]) => ref.replace(/^refs\/(heads|remotes\/origin)\//, '')))) {
      if (name === main || open.length === OPEN || !(local.has(name) || remote.has(name))) continue;
      // The copy here goes first while it has something the server does not.
      const [mine, theirs] = [local.get(name), remote.get(name)];
      const own = mine && (!theirs || !(await this.holds(git, theirs, mine)));
      const branch = await this.branch(git, name, own ? mine : theirs, tip, Boolean(theirs), issues);
      if (branch) open.push(branch);
    }
    const log = parse(await git(['log', '-n', '5000', '--topo-order', `--since=${DAYS[0]} days ago`, FORMAT, tip, '--']));
    if (!log.length) log.push(...parse(await git(['log', '-n', '1', FORMAT, tip, '--']))); // nothing for long
    const { own, merged } = history(log, main);
    const commits = own.map((c) => ({ ...shown(c), landedAt: time(c.committed), tag: tags.has(c.sha) ? cut(tags.get(c.sha), 60) : null }));
    let report;
    for (const days of DAYS) {
      const since = new Date(Date.now() - days * 24 * 60 * 60_000).toISOString();
      const kept = commits.filter((c) => c.landedAt >= since);
      report = { main: cut(main, 200), reached: known.reached, commits: kept.length ? kept : commits.slice(0, 1), branches: open, merged: merged.filter((m) => m.at >= since) };
      if (Buffer.byteLength(JSON.stringify(report)) <= REPORT_BYTES) return report;
    }
    return { ...report, commits: report.commits.slice(0, 200), merged: [] };
  }

  // Whether the first commit has the second one in its history.
  async holds(git, sha, older) {
    return (await git(['rev-list', '--count', older, '--not', sha])).trim() === '0';
  }

  // null: it has nothing the main branch does not, or the owner keeps it to themselves.
  async branch(git, name, sha, main, server, { of, name: pattern }) {
    const key = `${main} ${sha}`;
    const about = this.compared.get(key) ?? (await this.compare(git, main, sha));
    this.compared.delete(key);
    this.compared.set(key, about);
    if (this.compared.size > 500) this.compared.delete(this.compared.keys().next().value);
    if (!about) return null;
    const issue = about.commits.map((c) => of.get(c.sha)).find(Boolean) ?? name.match(pattern ?? /$^/)?.[1].toUpperCase() ?? null;
    return server || issue ? { name: cut(name, 200), server, issue, ...about } : null;
  }

  async compare(git, main, sha) {
    const [behind, ahead] = (await git(['rev-list', '--left-right', '--count', '--no-merges', `${main}...${sha}`])).trim().split(/\s+/).map(Number);
    if (!ahead) return null;
    // Squashed or rebased on the server: other commits, but merging would change nothing. An older git cannot tell.
    const out = await git(['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', main, sha], { codes: [0, 1], env: { GIT_NO_LAZY_FETCH: '1' } }).catch(() => null);
    const [tree, ...files] = out?.split('\0').filter(Boolean) ?? [];
    if (tree && tree === (await git(['rev-parse', `${main}^{tree}`])).trim()) return null;
    const base = (await git(['merge-base', main, sha], { codes: [0, 1] })).trim();
    const from = base && (await git(['log', '-1', '--format=%ct', base, '--'])).trim();
    const commits = parse(await git(['log', '-n', String(SHOWN), '--no-merges', FORMAT, sha, '--not', main, '--']));
    return { from: from ? time(from) : null, ahead, behind, conflicts: out === null ? null : files.slice(0, FILES).map((f) => cut(f, 200)), commits: commits.map(shown) };
  }
}

module.exports = { Branches, history };
