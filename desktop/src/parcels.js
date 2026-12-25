// Results of test builds on their way from the computer that made them to those that want them (docs/api.md, "Test builds").
// The one that waits listens, because a person sits at it and can answer its firewall; the one that has the result connects and
// sends the files, going on from where it was cut off. The site only tells each of them of the other. Here is also where the
// builds a person tries are kept: one folder for each, always the newest.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pipeline } = require('stream/promises');
const { execFile } = require('child_process');
const peers = require('./peers');
const store = require('./store');

const MARK = '.domovoi-build.json'; // in a folder made here: which build it is
const TELL_MS = 5000;
const AGAIN_MS = 60_000; // the other computer may be switching networks
const LIST_BYTES = 64 * 1024 * 1024; // a list of files longer than this is no game

const clean = (name) => name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^[. ]+|[. ]+$/g, '').slice(0, 80) || '_'; // eslint-disable-line no-control-regex
const isPlain = (name) => typeof name === 'string' && name.length < 1000 && !/[\\:\0]/.test(name) && name.split('/').every((part) => part && part !== '.' && part !== '..');

// Everything in a folder: { path, size, exec } for a file, { path, link } for a link, { path, folder } for an empty folder.
async function list(dir, at = '') {
  const found = [];
  for (const entry of await fs.promises.readdir(path.join(dir, at), { withFileTypes: true })) {
    const name = at ? `${at}/${entry.name}` : entry.name;
    const file = path.join(dir, name);
    if (entry.isSymbolicLink()) found.push({ path: name, link: await fs.promises.readlink(file) });
    else if (entry.isDirectory()) {
      const inner = await list(dir, name);
      found.push(...(inner.length ? inner : [{ path: name, folder: true }]));
    } else if (entry.isFile()) {
      const { size, mode } = await fs.promises.stat(file);
      found.push({ path: name, size, ...(process.platform !== 'win32' && mode & 0o100 && { exec: true }) });
    }
  }
  return found;
}
const sizeOf = async (dir) => (await list(dir)).reduce((n, f) => n + (f.size ?? 0), 0);

// The list comes from another computer: nothing in it may lead out of the folder.
function checked(files) {
  const good = (f) =>
    isPlain(f?.path) &&
    (f.folder === true || (typeof f.link === 'string' ? !path.posix.isAbsolute(f.link) && !/[\\:\0]/.test(f.link) && !path.posix.normalize(path.posix.join(path.posix.dirname(f.path), f.link)).startsWith('..') : Number.isSafeInteger(f.size) && f.size >= 0));
  if (!Array.isArray(files) || !files.length || !files.every(good) || new Set(files.map((f) => f.path)).size !== files.length) throw new Error('The list of files is wrong');
  return files;
}

// A zip keeps what Windows cannot say of a macOS app, such as what may be run. Each system unpacks it with its own program.
function unpack(file, to) {
  const [bin, args] = process.platform === 'darwin' ? ['/usr/bin/ditto', ['-x', '-k', file, to]] : process.platform === 'win32' ? [path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', file, '-C', to]] : ['unzip', ['-q', file, '-d', to]];
  return new Promise((resolve, reject) => execFile(bin, args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (e) => (e ? reject(e) : resolve())));
}

class Parcels {
  constructor(runner, home = path.join(os.homedir(), 'Domovoi Builds'), out = path.join(store.DIR, 'test-builds')) {
    this.runner = runner;
    this.home = home;
    this.out = out; // build id → what has come out here and has not been handed over yet
    this.coming = path.join(home, '.incoming'); // on the same disk as where the builds end up
    this.addresses = peers.addresses;
    this.me = peers.identity();
    this.server = null;
    this.expected = new Map(); // build id → { ...what the site says of it, files, received, socket, writing, whole, note, told }
    this.sending = new Map(); // build id and computer id → { project, stop }
    this.tried = new Map(); // the same → { to, again }: where it went, and when to go there again if it did not work
    this.builds = this.kept();
  }

  // The builds here, newest first.
  kept() {
    const folders = (dir) => {
      try {
        return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => path.join(dir, e.name));
      } catch {
        return [];
      }
    };
    return folders(this.home).flatMap(folders).map((folder) => {
      const mark = this.mark(folder);
      return mark && { ...mark, folder };
    }).filter(Boolean).sort((a, b) => b.at - a.at);
  }

  mark(folder) {
    try {
      return JSON.parse(fs.readFileSync(path.join(folder, MARK), 'utf8'));
    } catch {
      return null;
    }
  }

  // Follows every reading of the site. making: the id of the build that was in the works when it was read.
  async sync(site, { sends, receives }, making) {
    this.site = site;
    for (const [key, { stop }] of this.sending) if (!sends.some((x) => `${x.id} ${x.computer.id}` === key)) stop();
    for (const id of await fs.promises.readdir(this.out).catch(() => [])) {
      if (id !== making && !sends.some((x) => x.id === id)) await fs.promises.rm(path.join(this.out, id), { recursive: true, force: true }).catch(() => {});
    }
    for (const id of this.expected.keys()) if (!receives.some((r) => r.id === id)) this.forget(id);
    const parts = await fs.promises.readdir(this.coming).catch(() => []);
    for (const name of parts) if (!receives.some((r) => name.startsWith(r.id))) await fs.promises.rm(path.join(this.coming, name), { recursive: true, force: true }).catch(() => {});
    if (this.runner.measuring()) return this.close(); // a disk and a network at work would spoil its numbers
    for (const r of receives) await this.expect(r).catch((e) => this.trouble(r.id, e.message));
    for (const x of sends) if (x.to) this.send(x);
    if (![...this.expected.values()].some((r) => r.open)) this.close();
  }

  // ---------- what comes here ----------

  async expect(r) {
    const known = this.expected.get(r.id);
    if (known?.placing) return;
    const e = Object.assign(known ?? { received: 0, note: '', told: '' }, r);
    this.expected.set(r.id, e);
    if (this.builds.some((b) => b.id === r.id)) return this.arrived(e); // the site has not heard of it yet
    if (e.whole || this.mark(path.join(this.coming, `${r.id}.out`))) {
      e.whole = true;
      return void this.place(e);
    }
    if (fs.existsSync(path.join(this.out, r.id))) {
      // Made on this very computer. Where the disk can, a copy takes no room.
      e.whole = true;
      const dir = path.join(this.coming, r.id);
      e.placing = true;
      return void fs.promises.rm(dir, { recursive: true, force: true })
        .then(() => fs.promises.cp(path.join(this.out, r.id), dir, { recursive: true, verbatimSymlinks: true, mode: fs.constants.COPYFILE_FICLONE }))
        .then(() => this.place(e), (error) => {
          e.placing = e.whole = false;
          return this.trouble(r.id, error.message);
        });
    }
    e.open = Boolean(r.from.online && r.from.peer);
    if (!e.open) return;
    fs.mkdirSync(this.coming, { recursive: true });
    const { bavail, bsize } = await fs.promises.statfs(this.coming);
    if (bavail * bsize < r.size - e.received) {
      e.open = false;
      throw new Error(`Not enough space on the disk: the build takes ${(r.size / 1e9).toFixed(1)} GB`);
    }
    e.note = '';
    this.server ??= await peers.listen(this.me, (peer) => [...this.expected.values()].some((x) => x.open && x.from.peer === peer), (...a) => this.take(...a));
    await this.tell(e);
  }

  // Says where this computer listens and how much has come. The site forgets nothing, so the same is not said twice.
  async tell(e) {
    const said = { state: 'ready', addresses: this.addresses(), port: this.server?.address()?.port, received: e.received, note: e.note };
    if (!said.port) return;
    if (!said.addresses.length) throw new Error('This computer is not in a local network');
    const text = JSON.stringify(said);
    if (text === e.told) return;
    await this.site.testBuildCopy(e.id, said);
    e.told = text;
  }

  async trouble(id, note) {
    const e = this.expected.get(id);
    if (!e || e.note === note) return;
    e.note = note;
    e.told = '';
    this.runner.emit('status');
    await this.site.testBuildCopy(id, { state: 'waiting', received: e.received, note: note.slice(0, 500) }).catch(() => {});
  }

  // POST /<build> brings the list of files and is told how much of each is here, PUT /<build>/<number> brings the rest of one,
  // POST /<build>/done ends it.
  async take(req, res, peer) {
    const [, id, part] = req.url.split('/');
    const e = this.expected.get(id);
    const no = (status, message) => res.writeHead(status, { Connection: 'close' }).end(JSON.stringify({ message }));
    if (!e?.open || e.whole || e.from.peer !== peer) return no(409, 'This build is not needed here any more');
    const dir = path.join(this.coming, id);
    const file = (f) => path.join(dir, ...f.path.split('/'));
    const has = (f) => fs.promises.lstat(file(f)).then((s) => s.size, () => null);
    if (req.method === 'POST' && !part) {
      let text = '';
      for await (const piece of req.setEncoding('utf8')) if ((text += piece).length > LIST_BYTES) return no(413, 'The list of files is too long');
      const files = checked(JSON.parse(text));
      // One connection writes at a time: what is left of a broken one goes first.
      if (e.socket !== req.socket) e.socket?.destroy();
      e.socket = req.socket;
      await e.writing?.catch(() => {});
      e.files = files;
      e.note = '';
      const here = [];
      for (const f of files) {
        await fs.promises.mkdir(f.folder ? file(f) : path.dirname(file(f)), { recursive: true });
        if (f.size === undefined) {
          here.push(null);
          continue;
        }
        let size = await has(f);
        if (size === null || size > f.size) {
          await fs.promises.writeFile(file(f), '');
          size = 0;
        }
        here.push(size);
      }
      e.received = here.reduce((n, size) => n + size, 0);
      this.runner.emit('status');
      return res.end(JSON.stringify({ has: here }));
    }
    if (e.socket !== req.socket) return no(409, 'Another connection has taken over');
    if (part === 'done') {
      for (const f of e.files) if (f.size !== undefined && (await has(f)) !== f.size) return no(409, `${f.path} did not come whole`);
      // Links are the last, so that no file is written through one.
      for (const f of e.files) {
        if (f.link !== undefined) {
          await fs.promises.rm(file(f), { force: true });
          await fs.promises.symlink(f.link, file(f));
        } else if (f.exec) await fs.promises.chmod(file(f), 0o755);
      }
      e.whole = true;
      res.end('{}', () => (e.open = false)); // until then the server must not close
      return void this.place(e);
    }
    const f = e.files[Number(part)];
    const size = f?.size === undefined ? null : await has(f);
    if (size === null || Number(req.headers['content-length']) !== f.size - size) return no(409, 'This is not the part that is missing');
    const count = (d) => {
      e.received += d.length;
      if (Date.now() - (e.at ?? 0) < TELL_MS) return;
      e.at = Date.now();
      this.runner.emit('status');
      this.tell(e).catch(() => {});
    };
    req.on('data', count);
    e.writing = pipeline(req, fs.createWriteStream(file(f), { flags: 'a' }));
    await e.writing;
    res.end('{}');
  }

  // Puts a whole build where the last one was. That one may be running: Windows does not let it go then.
  async place(e) {
    e.placing = true;
    const dir = path.join(this.coming, e.id);
    const out = `${dir}.out`;
    const folder = path.join(this.home, clean(e.project), clean(e.name));
    try {
      if (!this.mark(out)) {
        await fs.promises.rm(out, { recursive: true, force: true });
        const names = await fs.promises.readdir(dir);
        if (names.length === 1 && /\.zip$/i.test(names[0])) {
          await fs.promises.mkdir(out);
          await unpack(path.join(dir, names[0]), out).catch(async () => {
            // Without a program for it the person unpacks it.
            await fs.promises.rm(out, { recursive: true, force: true });
            await fs.promises.rename(dir, out);
          });
        } else await fs.promises.rename(dir, out);
        await fs.promises.writeFile(path.join(out, MARK), JSON.stringify({ id: e.id, projectId: e.projectId, project: e.project, name: e.name, commit: e.commit, issues: e.issues, at: Date.now() }));
      }
      const mark = this.mark(out);
      if (fs.existsSync(folder)) {
        const old = this.mark(folder);
        if (old?.projectId !== e.projectId || old.name !== e.name) throw new Error(`The folder ${folder} is needed for the build, but something else is there. Rename or remove it`);
        await fs.promises.rename(folder, `${dir}.old`).catch((error) => {
          throw ['EPERM', 'EBUSY', 'EACCES'].includes(error.code) ? new Error('The last build is open. Close it, and the new one takes its place') : error;
        });
      }
      await fs.promises.mkdir(path.dirname(folder), { recursive: true });
      await fs.promises.rename(out, folder);
      for (const left of [dir, `${dir}.old`]) await fs.promises.rm(left, { recursive: true, force: true }).catch(() => {});
      this.builds = this.kept();
      this.runner.emit('test-build', { ...mark, folder });
      await this.arrived(e);
    } catch (error) {
      await this.trouble(e.id, error.message);
      this.again();
    } finally {
      e.placing = false;
      this.runner.emit('status');
      this.runner.emit('test-build-done');
    }
  }

  async arrived(e) {
    e.open = false;
    await this.site.testBuildCopy(e.id, { state: 'done', received: e.size }).then(() => this.expected.delete(e.id), () => this.again());
  }

  forget(id) {
    const e = this.expected.get(id);
    if (e.placing) return;
    e.socket?.destroy();
    this.expected.delete(id);
  }

  // ---------- what goes from here ----------

  async send({ id, computer, to }) {
    const key = `${id} ${computer.id}`;
    const tried = this.tried.get(key);
    const where = JSON.stringify(to);
    if (this.sending.has(key) || (tried?.to === where && Date.now() < tried.again)) return;
    const closing = new AbortController();
    this.sending.set(key, { stop: () => closing.abort() });
    this.runner.emit('status');
    const { site } = this;
    const note = await this.hand(path.join(this.out, id), id, computer, to, closing.signal).catch((e) => e.message);
    this.sending.delete(key);
    // What has come whole is not sent again while the other computer unpacks it. One that has started anew listens elsewhere.
    this.tried.set(key, { to: where, again: note ? Date.now() + AGAIN_MS : Infinity });
    if (note && !closing.signal.aborted) {
      await site.testBuildTrouble(id, computer.id, note.slice(0, 500)).catch(() => {});
      this.again();
    }
    this.runner.emit('status');
    this.runner.emit('test-build-done');
  }

  // Resolves to nothing when the other computer has all of it, else throws.
  async hand(dir, id, { name }, to, signal) {
    if (!fs.existsSync(dir)) throw new Error('The result is not on the computer that built it any more. Build it again');
    const files = await list(dir);
    const line = await peers.dial(this.me, to, signal).catch(() => {
      throw new Error(`Could not connect to “${name}” in the local network. Both computers must be in the same one, and the firewall there must let Domovoi in`);
    });
    try {
      const { has } = await line.ask('POST', `/${id}`, JSON.stringify(files));
      for (const [i, f] of files.entries()) {
        if (f.size === undefined || has[i] === f.size) continue;
        await line.ask('PUT', `/${id}/${i}`, { stream: fs.createReadStream(path.join(dir, f.path), { start: has[i] }), size: f.size - has[i] });
      }
      await line.ask('POST', `/${id}/done`);
    } finally {
      line.close();
    }
  }

  again() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.runner.soon(), AGAIN_MS);
    this.timer.unref();
  }

  busy() {
    return this.sending.size > 0 || [...this.expected.values()].some((e) => e.placing || (e.open && e.received > 0));
  }

  snapshot() {
    return {
      builds: this.builds.map(({ id, project, name, issues, commit, at }) => ({ id, project, name, issues, commit, at })),
      coming: [...this.expected.values()].map(({ id, project, name, issues, size, received, note, placing, from }) => ({ id, project, name, issues, size, received, note, placing: Boolean(placing), from: from.name, online: from.online })),
      sending: this.sending.size,
    };
  }

  close() {
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = null;
    for (const e of this.expected.values()) e.told = '';
  }

  stop() {
    for (const { stop } of this.sending.values()) stop();
    this.close();
  }

  // What to open for a person: the only program there, else the folder.
  target(id) {
    const { folder } = this.builds.find((b) => b.id === id) ?? {};
    if (!folder) return null;
    for (let at = folder; ; ) {
      const entries = fs.readdirSync(at, { withFileTypes: true }).filter((e) => !e.name.startsWith('.') && e.name !== '__MACOSX');
      const runs = entries.filter((e) => ({ darwin: /\.app$/, win32: /\.exe$/i, linux: /\.(AppImage|x86_64|arm64)$/ })[process.platform]?.test(e.name));
      if (runs.length === 1) return path.join(at, runs[0].name);
      if (runs.length || entries.length !== 1 || !entries[0].isDirectory()) return folder;
      at = path.join(at, entries[0].name);
    }
  }
}

module.exports = { Parcels, list, sizeOf, checked };
