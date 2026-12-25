// Builds for a person to try (docs/api.md, "Test builds"): when an issue comes to the status chosen on the site, a computer with
// the right system builds the newest commit of the main branch on the server. The commands are in the project's own file and
// need the owner's word, as with releases, whose folder and turn they share. What came out goes to parcels.js.
const fs = require('fs');
const path = require('path');
const { nameOf, gitIn } = require('./mainline');
const { Shipping, isText, cut } = require('./shipping');
const { sizeOf } = require('./parcels');

const GIT_MS = 2 * 60 * 60_000; // the first copy of a game may bring many gigabytes

// The path of a result: in the project's folder, whatever the system writes between its parts.
const inside = (value) => isText(value, 300) && !/^([\\/]|[a-z]:)/i.test(value) && value.split(/[\\/]/).every((part) => part && part !== '.' && part !== '..');

function parse(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch (e) {
    throw new Error(`This is not JSON: ${cut(e.message, 200)}`);
  }
  const builds = file?.builds;
  if (!Array.isArray(builds) || !builds.length || builds.length > 9) throw new Error('builds must be a list, from 1 to 9');
  for (const b of builds) {
    if (!isText(b?.name, 60)) throw new Error('Every build needs a name, up to 60 characters');
    if (!['macos', 'windows', 'linux'].includes(b.os)) throw new Error(`“${b.name}”: os must be macos, windows or linux, the system of the computer that builds`);
    if (!Array.isArray(b.steps) || !b.steps.length || b.steps.length > 20 || !b.steps.every((x) => isText(x, 2000))) throw new Error(`“${b.name}”: steps must be a list of commands, from 1 to 20`);
    if (!inside(b.result)) throw new Error(`“${b.name}”: result must be a path in the project folder, of the file or folder that is built`);
  }
  if (new Set(builds.map((b) => b.name)).size !== builds.length) throw new Error('Names of builds must not repeat');
  return { channels: [], targets: builds.map(({ name, os, steps, result }) => ({ name, os, steps, result, check: false })) };
}

class TestBuilds extends Shipping {
  file = '.domovoi/build.json';
  kind = 'build';
  parse = parse;

  async sync(s, site, queue) {
    const wanted = (id) => queue.builds.some((b) => b.id === id);
    if (this.current && !wanted(this.current.target.id)) this.stop();
    for (const [id, { close }] of this.asked) {
      if (wanted(id)) continue;
      this.asked.delete(id);
      close();
    }
    if (this.current || s.paused || this.runner.holds() || this.runner.measuring() || this.runner.shipping.busy()) return;
    // One cut off by the end of the app is begun again: nothing has been sent out. The same commands are asked about once.
    const asks = (b) => [...this.asked.values()].some(({ target }) => target.projectId === b.projectId && target.name === b.name);
    const next = queue.builds.filter((b) => !asks(b)).sort((a, b) => (a.state === 'waiting') - (b.state === 'waiting'))[0];
    if (next) this.start(s, site, next);
  }

  async work(c, p) {
    const { target } = c;
    if (!p?.folder) throw new Error('No project folder is chosen on this computer');
    const git = gitIn(p.folder, { timeout: GIT_MS });
    await git('fetch', '--quiet', 'origin');
    const [sha, at, subject = ''] = (await git('log', '-1', '--format=%H%n%cI%n%s', await nameOf(git))).split('\n');
    c.commit = { sha, at, subject: cut(subject, 200) };
    const text = await git('show', `${sha}:./${this.file}`).catch(() => {
      throw new Error(`The main branch on the server has no ${this.file}`);
    });
    const mine = parse(text).targets.find((t) => t.name === target.name && t.os === target.os);
    if (!mine) throw new Error(`${this.file} has no build “${target.name}” for this system`);
    if (!this.allowed(c, mine.steps)) return { state: 'approval' };
    return this.inCopy(c, p.folder, sha, false, async (cwd) => {
      const made = path.join(cwd, ...mine.result.split(/[\\/]/));
      // An engine may fail without saying so: what an older build has left must not pass for the new one.
      fs.rmSync(made, { recursive: true, force: true });
      fs.mkdirSync(path.dirname(made), { recursive: true });
      const trouble = await this.steps(c, mine.steps, cwd, { ...process.env, DOMOVOI_BUILD_COMMIT: sha });
      if (trouble || c.stopped) return trouble;
      if (!fs.existsSync(made)) return { state: 'failed', note: `The commands ended without an error, but there is no ${mine.result}` };
      if (!fs.realpathSync(made).startsWith(fs.realpathSync(cwd) + path.sep)) return { state: 'failed', note: `${mine.result} leads out of the project folder` };
      await this.tell(c, { note: 'Keeping the result' });
      const kept = path.join(this.runner.parcels.out, target.id);
      fs.rmSync(kept, { recursive: true, force: true });
      fs.mkdirSync(kept, { recursive: true });
      const to = path.join(kept, path.basename(made));
      // The project may be on another disk.
      await fs.promises.rename(made, to).catch(() => fs.promises.cp(made, to, { recursive: true, verbatimSymlinks: true }));
      c.size = await sizeOf(kept);
      return { state: 'done' };
    });
  }

  report(c, { state, note, step, steps, log }) {
    return c.site.testBuilt(c.target.id, { state, note, step, steps, log, commit: c.commit, size: c.size });
  }
}

module.exports = { TestBuilds, parse };
