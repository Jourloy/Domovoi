const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-computer-'));
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? { app: { getPath: () => dir }, safeStorage: {} } : load(name, ...rest));
const computer = require('../src/computer');
const store = require('../src/store');
const work = require('../src/work');
const { DomovoiApp } = require('../src/domovoi');
after(() => fs.rmSync(dir, { recursive: true }));

test('the computer is told by one installation, its system and a name the site takes', async () => {
  const first = await computer.describe();
  assert.equal(first.os, { darwin: 'macos', win32: 'windows', linux: 'linux' }[process.platform]);
  assert.ok(first.name && first.name.length <= 80);
  assert.match(first.installation, /^[a-f0-9-]{36}$/);
  assert.equal(first.specs.cores, os.cpus().length);
  assert.equal(first.specs.memory, os.totalmem());
  assert.ok(first.specs.osVersion && first.specs.arch);
  assert.equal(typeof first.specs.gpu, 'string');
  store.saveSettings({ ...store.loadSettings(), theme: 'dark' });
  assert.equal((await computer.describe()).installation, first.installation);
  assert.equal(computer.clean(' \n', 'DESKTOP-1', 'Windows'), 'DESKTOP-1');
  assert.equal(computer.clean('', ' ', 'Linux'), 'Linux');
  assert.equal([...computer.clean('🖥'.repeat(90))].length, 80);
});

test('a project of another computer is off here and says where it is', () => {
  const workspace = { statuses: [], projects: ['game', 'site', 'docs'].map((id) => ({ id, name: id })) };
  const automation = { pauses: [], agents: [], path: [], maxPerProject: null, maxRunsPerDay: null, projects: ['site'] };
  const of = (extra) => Object.values(work.resolve({ ...automation, ...extra }, workspace, {}).projects).map((p) => [p.enabled, p.elsewhere]);
  const computers = [{ id: 'mac', name: 'MacBook' }, { id: 'pc', name: 'Gaming' }];
  const mac = { computer: computers[0], computers, computerId: 'mac', projectComputers: { game: 'pc' } };
  assert.deepEqual(of(mac), [[false, 'Gaming'], [true, ''], [false, '']]);
  assert.deepEqual(of({}), [[false, ''], [true, ''], [false, '']], 'a site with one computer');
  // The project of the Gaming computer is shared with this one, which gets it once both apps can share.
  const game = (extra) => work.resolve({ ...automation, ...mac, projectHelpers: { game: ['mac'] }, ...extra }, workspace, {}).projects.game;
  const { enabled, elsewhere, shared, helps } = game({ projects: ['game'] });
  assert.deepEqual([enabled, elsewhere, shared, helps], [true, '', true, true]);
  assert.equal(game({}).elsewhere, 'Gaming');
  assert.equal(game({ projects: ['game'], computer: computers[1] }).helps, false);
});

test('the button of the app follows the pause of this computer, not that of all work', () => {
  const workspace = { statuses: [], projects: [] };
  const automation = { pauses: [], agents: [], path: [], maxPerProject: null, maxRunsPerDay: null, projects: [] };
  const of = (paused, computer) => {
    const s = work.resolve({ ...automation, paused, computer }, workspace, {});
    return [s.paused, s.pausedHere];
  };
  assert.deepEqual(of(true, { id: 'mac', pausedAt: '2026-12-24T10:00:00Z' }), [true, true]);
  assert.deepEqual(of(true, { id: 'mac', pausedAt: null }), [true, false], 'paused on the site');
  assert.deepEqual(of(true, { id: 'mac' }), [true, true], 'an older site pauses all computers together');
  assert.deepEqual(of(false, undefined), [false, false]);
});

test('a site that knows one computer is not told of it', async () => {
  const site = new DomovoiApp('http://site', 'key');
  site.slug = 'ws';
  const answer = (status) => (site.request = async () => { throw Object.assign(new Error('no'), { status }); });
  answer(404);
  await site.register({});
  answer(401);
  await assert.rejects(site.register({}), { status: 401 });
});
