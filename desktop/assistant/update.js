// Updates by itself: on our site to the latest release, on a server of the owner's own to the version of that server, so the two
// always fit. A release has assistant.json (scripts/assistant.sh): the version and, for each system, the archive with its SHA-256.
const { execFile } = require('child_process');
const { createHash } = require('crypto');
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const { promisify } = require('util');
const { feed, newer } = require('../src/updates');
const { version: running } = require('../package.json');
const { DIR } = require('./home');

const run = promisify(execFile);
const VERSIONS = path.join(DIR, 'versions');
const CURRENT = path.join(DIR, 'current');

async function get(url, ms) {
  const res = await fetch(url, { signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res;
}

// server: the version of the owner's own server, null with our site. Resolves to the new version once it is in place, for the
// app to start again; to null when there is nothing newer.
async function update(server, base = feed(server).url, now = running) {
  if (server && !newer(server, now)) return null;
  const manifest = await (await get(`${base}/assistant.json`, 30_000)).json();
  if (!newer(manifest.version, now)) return null;
  const system = `${process.platform}-${process.arch}`;
  const file = manifest.files[system];
  if (!file) throw new Error(`Domovoi ${manifest.version} has no build for ${system}`);

  const fresh = path.join(DIR, 'download');
  fs.rmSync(fresh, { recursive: true, force: true });
  fs.mkdirSync(fresh, { recursive: true, mode: 0o700 });
  try {
    const archive = path.join(fresh, 'app.tar.gz');
    await pipeline((await get(`${base}/${file.name}`, 30 * 60_000)).body, fs.createWriteStream(archive));
    const hash = createHash('sha256');
    await pipeline(fs.createReadStream(archive), hash);
    if (hash.digest('hex') !== file.sha256) throw new Error(`${file.name} did not arrive whole`);
    await run('tar', ['-xzf', archive, '-C', fresh]);
    const app = path.join(fresh, 'domovoi-assistant');
    // It has to start on this computer before the one that works is left.
    const { stdout } = await run(path.join(app, 'domovoi-assistant'), ['version'], { timeout: 60_000 });
    if (stdout.trim() !== manifest.version) throw new Error(`${file.name} is ${stdout.trim()}, not ${manifest.version}`);
    const place = path.join(VERSIONS, manifest.version);
    fs.rmSync(place, { recursive: true, force: true });
    fs.mkdirSync(VERSIONS, { recursive: true });
    fs.renameSync(app, place);
    fs.rmSync(`${CURRENT}.new`, { force: true });
    fs.symlinkSync(path.join('versions', manifest.version), `${CURRENT}.new`);
    fs.renameSync(`${CURRENT}.new`, CURRENT);
  } finally {
    fs.rmSync(fresh, { recursive: true, force: true });
  }
  for (const old of fs.readdirSync(VERSIONS)) if (![now, manifest.version].includes(old)) fs.rmSync(path.join(VERSIONS, old), { recursive: true, force: true });
  return manifest.version;
}

module.exports = { update, running };
