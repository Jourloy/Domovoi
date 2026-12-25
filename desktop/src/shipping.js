// Releases of projects (docs/releases.md): the owner presses a button on the site, and each computer builds and sends out the
// targets for its system at the same commit. The site says only which commit and which target. The commands are in the
// project's own file at that commit, and the owner allows them on this computer before they run here for the first time.
// They run in a copy of the project of its own, so the owner's edits and an open editor are not in the way.
const { spawn } = require('child_process');
const { createHash, randomUUID } = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { setTimeout: sleep } = require('timers/promises');
const store = require('./store');
const { run } = require('./copies');

const FILE = '.domovoi/release.json';
const LOOK_MS = 30_000; // the last pushed commit of a project is looked up this often,
const FETCH_MS = 5 * 60_000; // and the server asked for a newer one this often
const GIT_MS = 2 * 60 * 60_000; // the first copy of a game may bring many gigabytes
const TELL_MS = 10_000; // the end of the log goes to the site this often
const LOG_BYTES = 48_000; // the site's proxy takes 256 KB at a time
const APPROVALS = 20; // for one project

const cut = (text, n) => [...String(text)].slice(0, n).join('');
const isText = (value, max) => typeof value === 'string' && value.trim() !== '' && [...value].length <= max;

// The project's file. What is wrong with it is shown on the site, so in its language.
function parse(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch (e) {
    throw new Error(`This is not JSON: ${cut(e.message, 200)}`);
  }
  const { channels = [], targets, check } = file ?? {};
  if (!Array.isArray(channels) || channels.length > 10 || !channels.every((c) => isText(c, 60))) throw new Error('channels must be a list of names, up to 10');
  if (!Array.isArray(targets) || !targets.length || targets.length > 9) throw new Error('targets must be a list of platforms, from 1 to 9');
  const all = [...targets.map((t) => ({ ...t, check: false })), ...(check ? [{ name: 'Check', ...check, check: true }] : [])];
  for (const t of all) {
    if (!isText(t.name, 60)) throw new Error('Every platform needs a name, up to 60 characters');
    if (!['macos', 'windows', 'linux'].includes(t.os)) throw new Error(`“${t.name}”: os must be macos, windows or linux`);
    if (!Array.isArray(t.steps) || !t.steps.length || t.steps.length > 20 || !t.steps.every((x) => isText(x, 2000))) throw new Error(`“${t.name}”: steps must be a list of commands, from 1 to 20`);
  }
  if (new Set(all.map((t) => t.name)).size !== all.length) throw new Error('Platform names must not repeat');
  return { channels, targets: all.map(({ name, os: system, steps, check: last }) => ({ name, os: system, steps, check: last })) };
}

const gitIn = (cwd) => (...args) => run('git', args, { cwd, timeout: GIT_MS, env: { ...process.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0' } });
const hashOf = (steps) => createHash('sha256').update(JSON.stringify(steps)).digest('hex');
// The end of a log as people read it: without colours and the lines a progress bar has written over.
function tail(file, bytes = LOG_BYTES) {
  let text;
  try {
    const { size } = fs.statSync(file);
    const from = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - from);
    const handle = fs.openSync(file, 'r');
    fs.readSync(handle, buffer, 0, buffer.length, from);
    fs.closeSync(handle);
    text = buffer.toString();
    if (from) text = text.slice(text.indexOf('\n') + 1);
  } catch {
    return '';
  }
  // eslint-disable-next-line no-control-regex
  const plain = text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r+\n/g, '\n');
  return plain.split('\n').map((line) => line.slice(line.lastIndexOf('\r') + 1)).join('\n');
}

// `key=value` lines the commands left about their result.
function outputs(file) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => /^([^=]+)=(.*)$/.exec(l)).filter((m) => m?.[1].trim());
  return Object.fromEntries(lines.slice(0, 20).map(([, key, value]) => [cut(key.trim(), 60), cut(value.trim(), 300)]));
}

class Shipping {
  // test-builds.js does the same with another file.
  file = FILE;
  kind = 'release';
  parse = parse;

  constructor(runner) {
    this.runner = runner;
    this.known = new Map(); // folder → { at, fetched, sha, plan }
    this.current = null; // what is built now: { target, project, projectId, run, child, step, steps, note, stopped }
    this.asked = new Map(); // target id → { target, close }: the owner is asked whether its commands may run
  }

  log(c) {
    return path.join(store.LOG_DIR, `${this.kind}-${c.projectId}.log`);
  }

  // ---------- what the site is told of each project ----------

  // Those of the projects with a folder here that have the file.
  async plans(s) {
    const found = await Promise.all(Object.values(s.projects).filter((p) => p.folder).map((p) => this.look(p, s).then((plan) => plan && { project: p.id, ...plan }, () => null)));
    return found.filter(Boolean);
  }

  async look(p, s) {
    const known = this.known.get(p.folder) ?? { at: 0, fetched: 0, sha: '', plan: null };
    this.known.set(p.folder, known);
    if (Date.now() - known.at < LOOK_MS) return known.plan;
    known.at = Date.now();
    const git = gitIn(p.folder);
    // The main branch on the server, whatever the folder is on now.
    const main = await git('rev-parse', '--verify', '--quiet', 'origin/HEAD').then(() => 'origin/HEAD', () => '@{upstream}');
    const [sha, at, subject = ''] = (await git('log', '-1', '--format=%H%n%cI%n%s', main)).split('\n');
    if (sha !== known.sha) {
      const text = await git('show', `${sha}:./${this.file}`).catch(() => null);
      known.sha = sha;
      known.plan = text === null ? null : { commit: { sha, at, subject: cut(subject, 200) }, ...this.told(text) };
    }
    // A copy that follows another computer is fetched by copies.js.
    const followed = p.elsewhere && s.copies?.[p.id]?.on;
    if (known.plan && !followed && !this.current && Date.now() - known.fetched > FETCH_MS) {
      known.fetched = Date.now();
      git('fetch', '--quiet').then(() => (known.at = 0), () => {});
    }
    return known.plan;
  }

  told(text) {
    try {
      const { channels, targets } = this.parse(text);
      return { channels, targets: targets.map(({ name, os: system, check }) => ({ name, os: system, check })), error: null };
    } catch (e) {
      return { channels: [], targets: [], error: cut(e.message, 300) };
    }
  }

  // ---------- what the site asks to build ----------

  // Follows every reading of the site.
  async sync(s, site) {
    const targets = await site.shipments();
    const wanted = (t) => targets.some((x) => x.id === t.id && x.attempt === t.attempt);
    if (this.current && !wanted(this.current.target)) this.stop();
    for (const [id, { target, close }] of this.asked) {
      if (wanted(target)) continue;
      this.asked.delete(id);
      close();
    }
    if (this.current) return;
    for (const t of targets.filter((x) => x.state === 'running')) await site.shipped(t, { state: 'failed', note: 'The app closed during the build. Start the release again.', log: '' });
    if (this.runner.holds() || this.runner.measuring() || this.runner.tests.busy()) return;
    const next = targets.find((t) => t.state !== 'running' && !this.asked.has(t.id));
    if (next) this.start(s, site, next);
  }

  async start(s, site, target) {
    const [project, p] = Object.entries(s.projects).find(([, x]) => x.id === target.projectId) ?? [];
    const c = (this.current = { target, site, project, projectId: target.projectId, run: `${this.kind} ${cut(project ?? '', 50)}`, child: null, step: 0, steps: 0, note: '', stopped: false });
    fs.writeFileSync(this.log(c), '');
    this.runner.emit('status');
    const end = await this.work(c, p).catch((e) => ({ state: 'failed', note: cut(e.message, 500) }));
    if (end) await this.tell(c, end, true);
    this.current = null;
    this.runner.emit('status');
    this.runner.emit('shipping-done');
    this.runner.soon();
  }

  // Resolves to what it came to; to nothing when it was stopped.
  async work(c, p) {
    const { target } = c;
    if (!p?.folder) throw new Error('No project folder is chosen on this computer');
    const git = gitIn(p.folder);
    await git('cat-file', '-e', `${target.sha}^{commit}`).catch(() => git('fetch', '--quiet'));
    const mine = parse(await git('show', `${target.sha}:./${FILE}`)).targets.find((t) => t.name === target.name && t.os === target.os && t.check === target.check);
    if (!mine) throw new Error(`${FILE} of this commit has no platform “${target.name}”`);
    if (!this.allowed(c, mine.steps)) return { state: 'approval' };
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-release-'));
    try {
      const files = { output: path.join(temp, 'output'), results: path.join(temp, 'results.json') };
      fs.writeFileSync(files.output, '');
      fs.writeFileSync(files.results, JSON.stringify(target.results ?? {}));
      const env = {
        ...process.env,
        DOMOVOI_RELEASE_COMMIT: target.sha,
        DOMOVOI_RELEASE_CHANNEL: target.channel ?? '',
        DOMOVOI_RELEASE_OUTPUT: files.output,
        DOMOVOI_RELEASE_RESULTS: files.results,
      };
      return await this.inCopy(c, p.folder, target.sha, true, async (cwd) => (await this.steps(c, mine.steps, cwd, env)) ?? { state: 'done', outputs: outputs(files.output) });
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  }

  // Whether the owner has let these commands run here; asks if not.
  allowed(c, steps) {
    c.steps = steps.length;
    const known = store.loadSettings().approvals[c.projectId]?.includes(hashOf(steps));
    if (!known) this.ask(c, steps);
    return known;
  }

  // Does the job in the copy of the project at this commit, in its turn among the heavy programs.
  async inCopy(c, folder, sha, exclusive, job) {
    let timer;
    let beat;
    const token = randomUUID();
    const { heavy } = this.runner;
    try {
      await this.tell(c, { note: 'Preparing a copy of the project' });
      const cwd = await this.copy(folder, sha);
      while (!c.stopped && !heavy.take(c.run, { token, exclusive, program: c.target.name }).granted) {
        if (!c.note.startsWith('Waiting')) await this.tell(c, { note: 'Waiting for agents to free the computer' });
        await sleep(2000);
      }
      if (c.stopped) return;
      heavy.find(c.run, token).limit = null; // it takes as long as it takes
      beat = setInterval(() => heavy.beat(c.run, token), 5000);
      timer = setInterval(() => this.tell(c, { note: c.note }), TELL_MS);
      return await job(cwd);
    } finally {
      clearInterval(timer);
      clearInterval(beat);
      heavy.release(c.run);
    }
  }

  // One command after another. Resolves to what went wrong, if anything did; to nothing when it was stopped too.
  async steps(c, steps, cwd, env) {
    for (const [i, command] of steps.entries()) {
      c.step = i + 1;
      await this.tell(c, {});
      if (c.stopped) return;
      const code = await this.exec(c, command, cwd, env);
      if (c.stopped) return;
      if (code) return { state: 'failed', note: `Command ${c.step} of ${c.steps} exited with code ${code}` };
    }
  }

  // A folder next to the project's, kept between releases: what an engine has built there is used again. Only a folder made
  // here is ever changed, whatever else has the same name.
  async copy(folder, sha) {
    const git = gitIn(folder);
    const dir = `${await git('rev-parse', '--show-toplevel')}-release`;
    const own = gitIn(dir);
    const mark = async () => path.join(await own('rev-parse', '--absolute-git-dir'), 'domovoi-release');
    if (!fs.existsSync(dir)) {
      await git('worktree', 'add', '--quiet', '--force', '--no-checkout', '--detach', dir, sha);
      fs.writeFileSync(await mark(), '');
    } else {
      const common = (g) => g('rev-parse', '--path-format=absolute', '--git-common-dir');
      const ours = fs.existsSync(path.join(dir, '.git')) && (await common(own)) === (await common(git)) && fs.existsSync(await mark());
      if (!ours) throw new Error(`The folder ${dir} is needed for releases, but something else is there. Rename or remove it`);
    }
    await own('checkout', '--quiet', '--force', '--detach', sha);
    await own('clean', '-ffdq'); // ignored files stay: they are the build's own
    if (fs.existsSync(path.join(dir, '.gitmodules'))) await own('submodule', 'update', '--quiet', '--init', '--recursive', '--force');
    return path.join(dir, await git('rev-parse', '--show-prefix'));
  }

  // The exit code of a command.
  exec(c, command, cwd, env) {
    const out = fs.openSync(this.log(c), 'a');
    fs.writeSync(out, `$ ${command}\n`);
    c.child = spawn(command, { shell: true, cwd, env, stdio: ['ignore', out, out], detached: process.platform !== 'win32', windowsHide: true });
    fs.closeSync(out);
    return new Promise((resolve, reject) => {
      c.child.on('error', reject);
      c.child.on('exit', (code, signal) => resolve(code ?? signal));
    }).finally(() => (c.child = null));
  }

  // last: the site has to hear of it, so it is told until it does.
  async tell(c, { state = 'running', note = '', outputs: result = {} }, last = false) {
    c.note = note;
    while (!c.stopped) {
      try {
        return await this.report(c, { state, note, step: c.step, steps: c.steps, outputs: result, log: tail(this.log(c)) });
      } catch (e) {
        if (e.status === 409 || e.status === 404) return this.stop(c);
        if (!last) return;
        await sleep(TELL_MS);
      }
    }
  }

  report(c, progress) {
    return c.site.shipped(c.target, progress);
  }

  stop(c = this.current) {
    if (!c || c.stopped) return;
    c.stopped = true;
    if (c.child) this.runner.kill(c.child);
  }

  busy() {
    return Boolean(this.current);
  }

  snapshot() {
    const c = this.current;
    return c && { project: c.project, target: c.target.name, step: c.step, steps: c.steps };
  }

  // ---------- the owner's word ----------

  // main.js shows the commands; a refusal ends the target.
  ask(c, steps) {
    const { target, project, projectId } = c;
    const closing = new AbortController();
    this.asked.set(target.id, { target, close: () => closing.abort() });
    const answer = async (yes) => {
      if (this.asked.get(target.id)?.target !== target) return; // stopped on the site meanwhile
      if (yes) {
        const s = store.loadSettings();
        const list = [...(s.approvals[projectId] ?? []), hashOf(steps)].slice(-APPROVALS);
        store.saveSettings({ ...s, approvals: { ...s.approvals, [projectId]: list } });
      } else await this.report(c, { state: 'failed', note: 'These commands were not allowed on the computer', log: '' }).catch(() => {});
      this.asked.delete(target.id);
      this.runner.poke();
    };
    this.runner.emit('shipping-asks', { kind: this.kind, file: this.file, project, target: target.name, steps, signal: closing.signal, answer });
  }
}

module.exports = { Shipping, parse, tail, outputs, isText, cut };
