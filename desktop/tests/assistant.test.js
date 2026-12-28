const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-assistant-')));
process.env.DOMOVOI_ASSISTANT_DIR = dir;
const home = require('../assistant/home');
const { serve, LIST } = require('../assistant/main');
const { TOOLS } = require('../assistant/tools');
const { update } = require('../assistant/update');

// The site: one code that works once, one key, two projects.
const calls = [];
let code = 'ABCDEFGHJKLM';
const site = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString();
  const at = new URL(req.url, 'http://site').pathname.replace('/api/v1', '');
  const call = { method: req.method, at, url: req.url, body: text && JSON.parse(text), token: req.headers.authorization?.slice(7) };
  calls.push(call);
  const say = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  if (at === '/connections/assistant') {
    if (call.token !== code) return say(400, { message: 'This code does not work.' });
    code = null;
    return say(200, { key: 'dma_1', assistant: { name: 'Dot' }, workspace: { slug: 'acme', name: 'Acme' } });
  }
  if (call.token !== 'dma_1') return say(401, { message: 'Sign in.' });
  if (at === '/me') return say(200, { user: { id: 'u', name: 'Dot' }, workspaces: [{ slug: 'acme' }] });
  if (at === '/workspaces/acme') return say(200, { statuses: [], projects: [{ id: 'p1', name: 'Site' }, { id: 'p2', name: 'Game' }] });
  if (at === '/workspaces/acme/rules/text') return say(200, { text: 'Be brief.' });
  if (at === '/workspaces/acme/articles') return say(200, { article: { identifier: 'DOM-7', stage: 'idea', words: 900 } });
  return say(404, { message: 'Not found.' });
});
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));

let app;
let at;
const post = (route, body, headers = {}) => fetch(`${at}/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const rpc = async (method, params) => (await (await post('mcp', { jsonrpc: '2.0', id: 1, method, params })).json()).result;
const use = async (name, args) => {
  const { content: [{ text }], isError } = await rpc('tools/call', { name, arguments: args });
  return { text, isError };
};

before(async () => {
  home.save({ site: await listen(site) });
  app = await serve(0);
  at = `http://127.0.0.1:${app.address().port}`;
});
after(() => {
  app.close();
  site.close();
  fs.rmSync(dir, { recursive: true });
});

test('its tools are described and none of them takes work', () => {
  const names = LIST.map((t) => t.name);
  for (const { name, description, inputSchema: { properties, required } } of LIST) {
    assert.ok(description, name);
    for (const [arg, { type, description: about }] of Object.entries(properties)) assert.ok(type && about, `${name}.${arg}`);
    for (const arg of required) assert.ok(properties[arg], `${name}.${arg}`);
  }
  for (const name of ['create_issue', 'create_article', 'create_post', 'create_contact', 'add_message', 'create_deal']) assert.ok(names.includes(name), name);
  for (const name of ['get_services', 'advance_build', 'submit_model', 'save_article_research', 'submit_measurement', 'ask_role', 'submit_deal']) assert.ok(!names.includes(name), name);
  assert.ok(!('question' in TOOLS.get('add_comment').tool.inputSchema.properties));
});

test('it is connected with an invite once, and the key stays on the computer', async () => {
  const early = await use('get_workspace', {});
  assert.ok(early.isError);
  assert.match(early.text, /Settings → Assistants/);
  assert.match((await rpc('initialize')).instructions, /not connected yet/);

  assert.ok((await use('connect_domovoi', { invite: 'WRONG' })).isError);
  const connected = await use('connect_domovoi', { invite: 'ABCD-EFGH-JKLM' });
  assert.deepEqual(JSON.parse(connected.text).projects, ['Site', 'Game']);
  assert.ok(!connected.text.includes('dma_1'));
  assert.equal(home.load().key, 'dma_1');
  assert.equal(fs.statSync(path.join(dir, 'settings.json')).mode & 0o777, 0o600);
  const { instructions } = await rpc('initialize');
  assert.match(instructions, /You take no issues/);
  assert.match(instructions, /Be brief\./);
});

test('it writes to the project that is named', async () => {
  const made = await use('create_article', { project: 'game', topic: 'Chairs', language: 'en', translation: ['ru'] });
  assert.deepEqual(JSON.parse(made.text), { id: 'DOM-7', stage: 'idea', words: 900 });
  const { body } = calls.at(-1);
  assert.deepEqual([body.projectId, body.languages, body.start], ['p2', ['ru'], false]);
  assert.match((await use('create_article', { project: 'Secret', topic: 'x', language: 'en' })).text, /no project "Secret" for you/);
  assert.match((await use('create_article', { topic: 'x' })).text, /"language" is missing/);
});

test('pages in a browser do not reach it', async () => {
  const call = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
  assert.equal((await post('mcp', call, { Origin: 'https://example.com' })).status, 403);
  assert.equal((await post('disconnect', {}, { Origin: 'null' })).status, 403);
  assert.equal((await post('claude', call)).status, 404);
  assert.equal(home.load().key, 'dma_1');
});

test('it updates to a newer version that starts, and to nothing else', { skip: process.platform === 'win32' }, async () => {
  const system = `${process.platform}-${process.arch}`;
  const files = new Map();
  const releases = http.createServer((req, res) => (files.has(req.url) ? res.end(files.get(req.url)) : res.writeHead(404).end()));
  const base = await listen(releases);
  // says: what the program in the archive answers to `version`.
  const release = (version, says = version, sha256) => {
    const work = fs.mkdtempSync(path.join(dir, 'release-'));
    fs.mkdirSync(path.join(work, 'domovoi-assistant'));
    fs.writeFileSync(path.join(work, 'domovoi-assistant', 'domovoi-assistant'), `#!/bin/sh\necho ${says}\n`, { mode: 0o755 });
    execFileSync('tar', ['-czf', path.join(work, 'a.tar.gz'), '-C', work, 'domovoi-assistant']);
    const archive = fs.readFileSync(path.join(work, 'a.tar.gz'));
    files.set('/a.tar.gz', archive);
    files.set('/assistant.json', JSON.stringify({ version, files: { [system]: { name: 'a.tar.gz', sha256: sha256 ?? createHash('sha256').update(archive).digest('hex') } } }));
  };
  const current = () => fs.readlinkSync(path.join(dir, 'current'));
  try {
    release('1.0.1');
    assert.equal(await update(null, base, '1.0.0'), '1.0.1');
    assert.equal(current(), 'versions/1.0.1');
    assert.equal(await update(null, base, '1.0.1'), null);
    release('1.0.2', '1.0.2', 'f'.repeat(64));
    await assert.rejects(update(null, base, '1.0.1'), /did not arrive whole/);
    release('1.0.2', 'broken');
    await assert.rejects(update(null, base, '1.0.1'), /is broken, not 1\.0\.2/);
    assert.equal(current(), 'versions/1.0.1');
    // A server of the owner's own that is not newer: nothing is even asked.
    files.clear();
    assert.equal(await update('1.0.1', base, '1.0.1'), null);
    release('1.0.2');
    assert.equal(await update('1.0.2', base, '1.0.1'), '1.0.2');
    release('1.0.3');
    await update(null, base, '1.0.2');
    assert.deepEqual(fs.readdirSync(path.join(dir, 'versions')).sort(), ['1.0.2', '1.0.3']);
  } finally {
    releases.close();
  }
});

test('the installer and the packages name the same systems', () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const systems = read('scripts/assistant.sh').match(/^SYSTEMS=\((.*)\)$/m)[1].split(' ');
  assert.deepEqual([...read('assistant/install.sh').matchAll(/__SHA_(\w+)__/g)].map((m) => m[1].replace('_', '-')), systems);
});
