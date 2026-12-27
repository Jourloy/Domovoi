// Articles: pages of the web, quotes looked for by the app, and which stages see the web.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { after, before, test } = require('node:test');
const { claude, codex } = require('../src/agents');
const { runCommand } = require('../src/commands');
const { DomovoiApp } = require('../src/domovoi');
const pages = require('../src/pages');
const pauses = require('../src/pauses');

const long = 'Sitting for more than eight hours a day is common in offices. '.repeat(10);
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Chairs &amp; backs</title>
<meta property="article:published_time" content="2026-05-01T10:00:00Z"><script>var hidden = "secret script";</script></head>
<body><h2>Height</h2><p>${long}</p><p>In 2025, <b>1&nbsp;204</b> people took part&nbsp;— “a third” felt better<sup>[4]</sup> after a month.</p></body></html>`;

let server;
let base;
const real = pages.isPublic;
before(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/moved') return res.writeHead(302, { Location: '/page' }).end();
    if (req.url === '/round') return res.writeHead(302, { Location: '/round' }).end();
    if (req.url === '/script') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<html><body><div id="root"></div></body></html>');
    if (req.url === '/file') return res.writeHead(200, { 'Content-Type': 'application/pdf' }).end('%PDF');
    if (req.url !== '/page') return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' }).end(zlib.gzipSync(html));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  pages.isPublic = real;
  server.close();
});
const reachable = (on) => (pages.isPublic = on ? () => true : real);

test('only public addresses are opened', async () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '100.64.1.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '2002:7f00:1::']) assert.equal(real(address), false, address);
  for (const address of ['1.1.1.1', '2606:4700::1111']) assert.equal(real(address), true, address);
  reachable(false);
  await assert.rejects(pages.read(`${base}/page`), /not public/);
  await assert.rejects(pages.read(`http://localhost:${server.address().port}/page`), /not public/);
  await assert.rejects(pages.read('file:///etc/hosts'), /not public/);
});

test('a page is read as a visitor sees it, and a quote is found in spite of its signs', async () => {
  reachable(true);
  const page = await pages.read(`${base}/moved`);
  assert.deepEqual([page.url, page.title, page.published], [`${base}/page`, 'Chairs & backs', '2026-05-01']);
  assert.match(page.text, /^## Height/);
  assert.ok(!page.text.includes('secret'));
  assert.ok(pages.has(page.text, 'In 2025, 1 204 people took part - "a third" felt better after a month'));
  assert.ok(pages.has(page.text, 'In 2025 … felt better'));
  assert.ok(!pages.has(page.text, 'felt better … In 2025'), 'the parts come in their order');
  assert.ok(!pages.has(page.text, 'In 2025, 1 304 people took part'));
  assert.ok(!pages.has(page.text, '…'));
  for (const [at, why] of [['/script', /without a browser/], ['/round', /address to address/], ['/none', /answered 404/], ['/file', /not a page/]]) await assert.rejects(pages.read(base + at), why);
});

const article = { identifier: 'DOM-1', stage: 'research', assignee: { name: 'Codex' }, title: 'Chairs', description: 'Chairs for home', project: { name: 'Farm' }, language: 'en', languages: ['de', 'ru'], minutes: 5, words: [850, 1150], minSources: 5,
  versions: [], sources: [], facts: [], knowledge: [{ id: 'k1', kind: 'note', use: 'cite', title: 'Ours', body: 'We have sold chairs since 1990.' }] };
function site(now = article) {
  const calls = [];
  return { calls, ws: async (at) => at, request: async (method, at, body) => {
    calls.push([method, at, body]);
    if (at.endsWith('/comments')) return { comments: [] };
    if (at.endsWith('/attachments')) return { attachments: [] };
    return { article: now };
  } };
}
const kept = async ({ base64, fileName }) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-article-')), fileName);
  fs.writeFileSync(file, Buffer.from(base64, 'base64'));
  return file;
};

test('the app looks for the quotes itself: what is not on the page is refused', async () => {
  reachable(true);
  const app = site();
  const save = (sources) => runCommand(app, ['article-research', 'DOM-1'], JSON.stringify({ summary: 'S', sources }), [], kept);
  const sent = () => app.calls.filter(([method]) => method === 'POST').map(([, at, body]) => [at, body.sources.flatMap((s) => s.facts.map((f) => f.found))]);
  await assert.rejects(save([{ url: `${base}/page`, title: 'P', facts: [{ claim: 'C', quote: 'half of them felt better' }] }]), /not on their pages[^]*half of them/);
  assert.deepEqual(sent(), []);
  const answer = JSON.parse(await save([
    { url: `${base}/page`, title: 'P', facts: [{ claim: 'C', quote: 'a third felt better', found: false }] },
    { url: `${base}/none`, title: 'N', facts: [{ claim: 'C', quote: 'anything', found: true }] },
    { knowledgeId: 'k1', title: 'Ours', facts: [{ claim: 'C', quote: 'since 1990' }] },
  ]));
  assert.deepEqual(sent(), [['/articles/DOM-1/research', [true, false, true]]]);
  assert.match(answer.notOpened[0], /answered 404/);
  await assert.rejects(save([{ url: `${base}/page` }]), /has to be JSON/);
  await assert.rejects(save([{ url: `${base}/page`, facts: [{ claim: 'C', quote: 'a third felt better' }] }]), /has to be JSON[^]*"title"/);
});

test('an article is shown with its research, plan and texts as files', async () => {
  const version = (id, kind, language, more) => ({ id, kind, language, number: 1, title: 'T', slug: 't', description: 'D', tags: ['a'], coverAlt: '', body: `${kind} ${id}`, ...more });
  const now = { ...article, stage: 'localization', acceptedVersionId: 'v1', facts: [{ number: 1, source: 1, claim: 'C', quote: 'Q', state: 'found', note: '' }, { number: 2, source: 1, claim: 'C2', quote: 'Q2', state: 'wrong', note: 'old' }],
    sources: [{ number: 1, url: 'https://a.example', title: 'A', published: '2026' }],
    versions: [version('v2', 'text', 'en'), version('d1', 'text', 'de', { sourceId: 'v1' }), version('r1', 'text', 'ru', { sourceId: 'v0' }), version('v1', 'text', 'en'), version('p1', 'plan', 'en')] };
  const shown = JSON.parse(await runCommand(site(now), ['article', 'DOM-1'], undefined, [], kept));
  assert.deepEqual([shown.missing, Object.keys(shown.files)], [['ru'], ['research', 'plan', 'text', 'de', 'ru']]);
  assert.match(fs.readFileSync(shown.files.text, 'utf8'), /text v1/, 'translations are made from the accepted text');
  assert.match(fs.readFileSync(shown.files.research, 'utf8'), /\[\^1\] C\n> Q[^]*\[\^2\] WRONG, do not use: C2/);
  assert.equal(shown.knowledge[0].text, 'We have sold chairs since 1990.');
});

test('the web is closed where the owner’s private notes are open', async () => {
  reachable(true);
  await assert.rejects(runCommand({ ...site(), offline: true }, ['page', `${base}/page`], undefined, [], kept), /the web is closed/);
  const page = JSON.parse(await runCommand(site(), ['page', `${base}/page`], undefined, [], kept));
  assert.match(fs.readFileSync(page.path, 'utf8'), /took part/);
  const options = { bin: 'x', prompt: '', mode: 'approve', system: '', folder: '/f', runDir: '/r' };
  assert.ok(claude.command({ ...options, offline: true }).args.includes('WebFetch'));
  assert.ok(!claude.command(options).args.includes('WebFetch'));
  assert.ok(codex.command({ ...options, offline: true }).args.includes('web_search="disabled"'));
  assert.equal(pauses.workOf({ id: 'DOM-1', staged: 'article' }, new Set()), 'articles');
});

test('an older site has no articles, and the site’s details reach the agent', async (t) => {
  const answers = [{ status: 404, body: { message: 'Not found.' } }, { status: 422, body: { message: 'Too few sources:', details: '4 / 5' } }];
  const usual = globalThis.fetch;
  t.after(() => { globalThis.fetch = usual; });
  globalThis.fetch = async () => {
    const { status, body } = answers.shift();
    return new Response(JSON.stringify(body), { status });
  };
  const app = Object.assign(new DomovoiApp('https://site.example', 'k'), { slug: 'ws' });
  assert.deepEqual(await app.staged('article', ['Farm']), []);
  await assert.rejects(app.request('POST', '/x', {}), /Too few sources: 4 \/ 5/);
});
