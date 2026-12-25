// Keeps this computer's copies of projects whose agents work on another one up to date: what was pushed there is fetched, the
// folder goes forward to it, and the owner's command builds it. It never goes any way but forward: a copy with commits of its
// own, or with edits the new commits touch, is left as it is, and the owner is told.
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { setTimeout: sleep } = require('timers/promises');
const { buildKey } = require('./builds');
const store = require('./store');
const { t } = require('./ui/language');

const EVERY_MS = 60_000; // the site tells of every change there, the server is not asked more often than this
const GIT_MS = 30 * 60_000; // a game may bring gigabytes

const run = (bin, args, options) =>
  new Promise((resolve, reject) =>
    execFile(bin, args, { maxBuffer: 16 * 1024 * 1024, windowsHide: true, ...options }, (e, out, err) => {
      if (e) reject(new Error(err?.trim() || e.message));
      else resolve(out.trim());
    }),
  );

// Unreal Editor keeps the project's packages and libraries open: they are not changed under it. Which project it has open is
// not told on every system, so any of them counts.
const isEditor = (list) => /(^|[\\/"])UnrealEditor(-|\.|"|$)/m.test(list);
const editorOpen = async () => isEditor(await (process.platform === 'win32' ? run('tasklist', ['/fo', 'csv', '/nh']) : run('ps', ['-axo', 'comm='])));

const logFile = (id) => path.join(store.LOG_DIR, `copy-${id}.log`);

class Copies {
  constructor(runner) {
    this.runner = runner;
    this.status = {}; // project id → { state, text, commit }, what the window shows
    this.told = {}; // project id → the trouble its owner has been told of
    this.at = 0; // when the last check ended
    this.building = null; // { id, child }
    this.editorOpen = editorOpen;
  }

  // The projects to keep up to date. Where agents work, they bring the folder forward themselves.
  list() {
    const s = this.runner.settings();
    return Object.entries(s.projects)
      .filter(([, p]) => p.elsewhere && p.folder && s.copies[p.id]?.on)
      .map(([name, p]) => ({ id: p.id, name, folder: p.folder, build: s.copies[p.id].build }));
  }

  // Follows every reading of the site. One check at a time.
  async check() {
    const list = this.list();
    if (this.building && !list.some((p) => p.id === this.building.id)) this.stop(); // turned off meanwhile
    clearTimeout(this.timer);
    if (!list.length) return;
    const wait = this.at + EVERY_MS - Date.now();
    if (this.checking) {
      this.again = true;
      return;
    }
    if (wait > 0) {
      this.timer = setTimeout(() => this.check(), wait);
      return;
    }
    this.checking = true;
    this.again = this.asked = false;
    for (const p of list) await this.update(p).catch((e) => this.set(p, 'failed', e.message));
    this.checking = false;
    this.at = this.asked ? 0 : Date.now();
    this.runner.emit('copies-done');
    if (this.again || list.some((p) => this.status[p.id].state === 'waiting')) this.timer = setTimeout(() => this.check(), this.asked ? 0 : EVERY_MS);
  }

  // Asked for by hand: at once, and a commit that did not build is tried again.
  now(id) {
    const p = this.list().find((x) => x.id === id);
    if (!p) return;
    delete this.saved(id).failed;
    this.asked = true; // also during a check, which may have passed this copy already
    this.at = 0;
    this.set(p, 'checking');
    return this.check();
  }

  // What is known of a copy after a restart: the commits last built and last failed to.
  saved(id) {
    return (this.runner.state.copies[id] ??= {});
  }

  set(p, state, text = '', commit = '') {
    this.status[p.id] = { state, text, commit };
    const trouble = ['failed', 'broken'].includes(state) && `${state} ${text} ${commit}`;
    if (trouble && this.told[p.id] !== trouble) {
      this.told[p.id] = trouble;
      this.runner.emit('copy-failed', { project: p.name, state, text });
    }
    if (state === 'current') delete this.told[p.id];
    this.runner.emit('status');
  }

  async update(p) {
    const git = (...args) => run('git', args, { cwd: p.folder, timeout: GIT_MS, env: { ...process.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0' } });
    const saved = this.saved(p.id);
    const upstream = await git('rev-parse', '--abbrev-ref', '@{upstream}').catch(() => {
      throw new Error(t('The folder is not on a branch that follows one on a server'));
    });
    try {
      await git('fetch', '--quiet');
    } catch (e) {
      return this.set(p, 'offline', e.message);
    }
    const [ahead, behind] = (await git('rev-list', '--left-right', '--count', 'HEAD...@{upstream}')).split(/\s+/).map(Number);
    if (ahead && behind) throw new Error(t('This copy and {upstream} went different ways: commits only here {ahead}, only there {behind}. Join them by hand', { upstream, ahead, behind }));
    const head = async (rev) => (await git('log', '-1', '--format=%h %s', rev)).slice(0, 200);
    let commit = await git('rev-parse', 'HEAD');
    // Commits the owner has not pushed yet are not built for them.
    const built = () => ahead || !p.build || saved.built === commit;
    if (!behind && built()) return this.set(p, 'current', '', await head('HEAD'));
    if (!behind && saved.failed === commit) return this.set(p, 'broken', t('The build failed'), await head('HEAD'));

    const wait = (await this.editorOpen()) ? t('Unreal Editor is open') : this.runner.measuring() ? t('A measurement is going on') : this.runner.holds() ? t('Domovoi is about to restart') : '';
    if (wait) return this.set(p, 'waiting', wait, await head('@{upstream}'));
    // Take the lock before a fast-forward so another build won't see its inputs change.
    const { heavy } = this.runner;
    const job = `copy ${p.name.slice(0, 50)}`;
    const build = buildKey(p.folder);
    const token = p.id;
    let beat;
    try {
      if (p.build && !ahead) {
        this.building = { id: p.id, run: job };
        while (!heavy.take(job, { token, program: 'Build', build }).granted) {
          this.set(p, 'waiting', t('Waiting for a build slot'));
          await sleep(2000);
          if (this.building.stopped) return this.set(p, 'stopped');
          if (this.runner.holds() || this.runner.measuring() || (await this.editorOpen())) return this.set(p, 'waiting', t('The project is busy'));
        }
        heavy.find(job, token).limit = null;
        beat = setInterval(() => heavy.beat(job, token), 5000);
        if (this.status[p.id]?.state === 'waiting' && (await git('rev-parse', 'HEAD')) !== commit) return this.set(p, 'waiting', t('The checkout changed'));
        if (this.building.stopped) return this.set(p, 'stopped');
      } else if (heavy.conflict({ build })) return this.set(p, 'waiting', t('Another build is using this checkout'));
      if (behind) {
        this.set(p, 'updating', '', await head('@{upstream}'));
        await git('merge', '--ff-only', '--quiet', '@{upstream}');
        commit = await git('rev-parse', 'HEAD');
      }
      const name = await head('HEAD');
      if (built()) return this.set(p, 'current', '', name);
      if (this.building.stopped) return this.set(p, 'stopped');
      this.set(p, 'building', '', name);
      const code = await this.build(p);
      if (code === null) return this.set(p, 'stopped', '', name); // by quitting or turning it off: the next check builds it
      saved[code ? 'failed' : 'built'] = commit;
      this.runner.save();
      if (code) this.set(p, 'broken', t('The build failed'), name);
      else this.set(p, 'current', '', name);
    } finally {
      clearInterval(beat);
      if (this.building) heavy.done(job, token);
      this.building = null;
    }
  }

  // The exit code of the owner's command, null when it was stopped.
  build(p) {
    const out = fs.openSync(logFile(p.id), 'w');
    const child = spawn(p.build, { shell: true, cwd: p.folder, stdio: ['ignore', out, out], detached: process.platform !== 'win32', windowsHide: true });
    fs.closeSync(out);
    this.building.child = child;
    return new Promise((resolve, reject) => {
      const end = (done, value) => {
        const { stopped } = this.building;
        done(stopped ? null : value);
      };
      child.on('error', (e) => end(reject, e));
      child.on('exit', (code) => end(resolve, code ?? 1));
    });
  }

  stop() {
    if (!this.building) return;
    this.building.stopped = true;
    if (this.building.child) this.runner.kill(this.building.child);
  }

  // The folder is changing: a measurement and an update of the app wait.
  busy() {
    return Object.values(this.status).some((c) => ['updating', 'building'].includes(c.state));
  }

  log(id) {
    try {
      return fs.readFileSync(logFile(id), 'utf8').slice(-200_000);
    } catch {
      return '';
    }
  }
}

module.exports = { Copies, isEditor, run };
