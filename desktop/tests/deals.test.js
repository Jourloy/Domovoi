// Requests of clients: an agent only sorts them out, and what a stranger wrote opens nothing else to it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-deals-'));
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? { app: { getPath: () => dir, getVersion: () => '0.0.0' }, safeStorage: {} } : load(name, ...rest));
const { claude, codex, antigravity } = require('../src/agents');
const { runCommand, serve } = require('../src/commands');
const { DomovoiApp } = require('../src/domovoi');
const { Runner } = require('../src/runner');
after(() => fs.rmSync(dir, { recursive: true }));

const contact = { id: 'k1', name: 'Ann', organization: 'Acme', email: 'ann@acme.test', links: [], note: '', conversationCount: 0, lastMessageAt: null };
const deal = { id: 'uuid-1', identifier: 'DOM-7', title: 'A site', description: '', stage: 'new', stageAt: '2026-01-01T10:00:00Z', updatedAt: '2026-01-01T10:00:00Z', createdAt: '2026-01-01T10:00:00Z', agentModel: 'opus', role: { id: 'r1' }, questionId: null, project: { id: 'p1', name: 'Farm' }, assignee: { id: 'c', name: 'Claude' }, contact: { id: 'k1', name: 'Ann' }, request: { text: 'Make us a site', fields: [] } };

function site(now = deal) {
  const calls = [];
  const app = Object.assign(new DomovoiApp('http://site', 'key'), { slug: 'ws' });
  app.request = async (method, at, body) => {
    const url = at.split('/ws')[1];
    calls.push([method, url, body]);
    if (url === '/contacts/k1') return { contact };
    if (url.startsWith('/deals?')) return { deals: [now, { ...now, id: 'uuid-2', identifier: 'DOM-3', stage: 'won' }] };
    if (url.startsWith('/deals')) return { deal: now };
    if (url.startsWith('/conversations?')) return { conversations: [], total: 0 };
    if (url === '/conversations') return { conversation: { id: 'v1', contact, channel: body.channel, subject: '', project: { name: 'Farm' }, deal: { identifier: 'DOM-7' }, state: 'draft', messageCount: 1 } };
    if (url.endsWith('/comments')) return { comments: [], comment: { id: 'c1', author: { name: 'Claude', kind: 'app' }, body: body?.body } };
    return { projects: [{ id: 'p1', name: 'Farm' }] };
  };
  return Object.assign(app, { calls });
}
const run = async (app, args, input) => JSON.parse(await runCommand(app, args, input, []));

test('a new request is a run of its own next to other work, and a comment on a deal has its own prompt', async () => {
  const r = Object.assign(new Runner(path.join(__dirname, '../prompts')), { site: { criteria: {} }, save() {}, report() {} });
  const settings = { agents: { claude: {} }, paths: {} };
  const list = (await site().staged('deal', ['Farm'])).slice(0, 1).map((v) => ({ ...v, agent: 'claude' }));
  const [job] = r.projectJobs(settings, ['claude'], 'Farm', [], list);
  assert.deepEqual([job.id, job.kind, job.staged, job.template, job.runsOn, job.role, job.aside], ['DOM-7', 'deal', 'deal', 'deal-new', 'opus', 'r1', true]);
  assert.match(r.task(job), /domovoi deal-submit DOM-7/);
  r.state.pending['DOM-7'] = { title: 'A site', project: 'Farm', comments: [{ thread: 't', body: 'They called', agent: 'claude', at: '' }], deal: { assignee: null, stage: 'talks', stageAt: deal.stageAt } };
  const [reply] = r.projectJobs(settings, ['claude'], 'Farm', [], []);
  assert.deepEqual([reply.kind, reply.staged, reply.template], ['comment', 'deal', 'deal-comment']);
  assert.match(r.task(reply), /They called/);
});

test('an older site has no deals', async () => {
  const app = Object.assign(new DomovoiApp('http://site', 'key'), { slug: 'ws' });
  app.request = async () => { throw Object.assign(new Error('Not found.'), { status: 404 }); };
  assert.deepEqual(await app.staged('deal', ['Farm']), []);
  await assert.rejects(app.staged('video', ['Farm']), /Not found/);
});

test('whatever mode the owner has chosen, what a stranger wrote gets no shell, web or files to change', () => {
  const options = { bin: 'x', prompt: '', system: '', folder: '/f', runDir: '/r', toolsUrl: 'http://tools' };
  const c = claude.command({ ...options, mode: 'bypassPermissions', untrusted: true }).args;
  assert.equal(c[c.indexOf('--permission-mode') + 1], 'default');
  assert.ok(c.includes('--strict-mcp-config') && !c.includes('--mcp-config'));
  for (const tool of ['WebFetch', 'WebSearch', 'Edit', 'Write']) assert.ok(c.indexOf(tool) > c.indexOf('--disallowedTools'), tool);
  const x = codex.command({ ...options, mode: 'full', untrusted: true }).args;
  assert.ok(x.includes('workspace-write') && x.includes('web_search="disabled"') && !x.includes('--dangerously-bypass-approvals-and-sandbox') && !x.some((a) => a.includes('game_tools')));
  const a = antigravity.command({ ...options, mode: 'skip', untrusted: true }).args;
  assert.ok(a.includes('accept-edits') && !a.includes('--dangerously-skip-permissions') && !a.join().includes('mcp('));
  assert.ok(claude.command({ ...options, mode: 'bypassPermissions' }).args.includes('bypassPermissions'), 'other runs keep the mode of the owner');
});

test('the agent sees the request as it came with the client’s card and other deals', async () => {
  const shown = await run(site(), ['deal', 'DOM-7']);
  assert.equal(shown.request.text, 'Make us a site');
  assert.equal(shown.contact.email, 'ann@acme.test');
  assert.deepEqual(shown.contactDeals.map((d) => [d.id, d.stage]), [['DOM-3', 'won']]);
});

test('an issue says whom it is for, and is made for a contact or a deal', async () => {
  const issue = { identifier: 'DOM-9', title: 'A demo', status: { name: 'Todo' }, priority: 0, labels: [], client: { contact: { id: 'k1', name: 'Ann' }, deal: { id: 'uuid-1', identifier: 'DOM-7', title: 'A site', projectId: 'p1' } } };
  const app = site();
  const { request } = app;
  app.request = async (method, at, body) => (at.includes('/issues') ? (app.calls.push([method, at.split('/ws')[1], body]), { issue, issues: [issue] }) : request(method, at, body));
  const made = await run(app, ['create', '--title', 'A demo', '--deal', 'DOM-7']);
  assert.deepEqual(made.client, { contact: { id: 'k1', name: 'Ann' }, deal: { id: 'DOM-7', title: 'A site' } });
  assert.equal(app.calls.find(([method]) => method === 'POST')[2].dealId, 'DOM-7');
  await run(app, ['update', 'DOM-9', '--contact', 'none']);
  assert.deepEqual(app.calls.find(([method]) => method === 'PATCH')[2], { contactId: null });
  await run(app, ['issues', '--deal', 'DOM-7']);
  assert.match(app.calls.at(-1)[1], /[?&]deal=uuid-1/);
});

test('a letter goes with files: new ones and those an issue has', async () => {
  const app = site();
  const { request } = app;
  const link = 'data:,';
  app.request = async (method, at, body) => {
    if (at.endsWith('/attachments')) return { upload: { id: 'u1', partSize: 10, parts: [] } };
    if (at.endsWith('/u1/complete')) return { attachment: { id: 'new' } };
    if (at.includes('/messages')) {
      app.calls.push([method, at.split('/ws')[1], body]);
      const files = (body.files ?? []).map((id) => ({ id, fileName: 'demo.zip', contentType: 'application/octet-stream', size: 5, author: { name: 'Ann' }, downloadUrl: link }));
      return { message: { id: 'm1', direction: 'out', status: 'draft', author: { name: 'Claude' }, body: 'Hello', files } };
    }
    return request(method, at, body);
  };
  const demo = path.join(dir, 'demo.zip');
  fs.writeFileSync(demo, 'demo');
  const attach = (args) => runCommand(app, args, undefined, [{ path: 'build/demo.zip', copy: demo }]).then(JSON.parse);
  const added = await attach(['add-message', 'v1', '--status', 'draft', '--text', 'Hello', '--attachment', 'old']);
  assert.deepEqual(app.calls.at(-1)[2].files, ['old', 'new']);
  assert.deepEqual(added.files.map((f) => [f.id, f.file, f.download]), [['old', 'demo.zip', link], ['new', 'demo.zip', link]]);
  await attach(['update-message', 'm1']);
  assert.deepEqual(app.calls.at(-1)[2], { status: undefined, sentAt: undefined, body: undefined, files: ['new'] });
  await run(app, ['update-message', 'm1', '--attachment', 'none']);
  assert.deepEqual(app.calls.at(-1)[2].files, []);
  await run(app, ['update-message', 'm1', '--status', 'sent']);
  assert.equal(app.calls.at(-1)[2].files, undefined, 'the files stay');
});

test('a run that sorts a request out can do nothing else', async () => {
  const app = Object.assign(site(), { sorts: 'DOM-7' });
  await run(app, ['update-deal', 'DOM-7', '--title', 'A site for Acme'], 'They want a site.');
  await run(app, ['deal-submit', 'dom-7']);
  assert.deepEqual(app.calls.filter(([method]) => method === 'PATCH').map(([, , body]) => JSON.parse(JSON.stringify(body))), [{ title: 'A site for Acme', description: 'They want a site.' }, { stage: 'sorted' }]);
  await assert.rejects(runCommand(app, ['update-deal', 'DOM-8', '--title', 'x'], undefined, []), /only sorts out DOM-7/);
  for (const args of [['create', '--title', 'x'], ['update', 'DOM-7', '--status', 'Done'], ['start-conversation', '--deal', 'DOM-7']]) await assert.rejects(runCommand(app, args, undefined, []), /only sorts out DOM-7/, args[0]);
});

test('an agent the owner talks to moves deals on, says who leads them and deletes', async () => {
  const app = site({ ...deal, stage: 'offer' });
  const answer = app.request;
  app.request = async (method, at, body) => (at === '/workspaces/ws' ? { members: [{ id: 'u1', name: 'Ann' }], projects: [{ id: 'p1', name: 'Farm' }, { id: 'p2', name: 'Shop' }] } : answer(method, at, body));
  const sent = () => JSON.parse(JSON.stringify(app.calls.at(-1).slice(0, 3)));
  await run(app, ['update-deal', 'DOM-7', '--stage', 'offer', '--leader', 'ann']);
  assert.deepEqual(sent(), ['PATCH', '/deals/DOM-7', { stage: 'offer', ownerId: 'u1' }]);
  await run(app, ['update-deal', 'DOM-7', '--leader', 'none']);
  assert.equal(sent()[2].ownerId, null);
  await assert.rejects(runCommand(app, ['update-deal', 'DOM-7', '--leader', 'Bob'], undefined, []), /no member "Bob"/);
  await assert.rejects(runCommand(app, ['deal-submit', 'DOM-7'], undefined, []), /sorted out already/);
  for (const [args, path] of [
    [['delete-issue', 'DOM-7'], '/issues/DOM-7'],
    [['delete-message', 'm1'], '/messages/m1'],
    [['delete-conversation', 'v1'], '/conversations/v1'],
    [['delete-contact', 'k1'], '/contacts/k1'],
    [['delete-contact', 'k1', '--project', 'shop'], '/projects/p2/contacts/k1'],
  ]) {
    assert.deepEqual(await run(app, args), { deleted: args[1] });
    assert.deepEqual(sent().slice(0, 2), ['DELETE', path]);
  }
  app.assistant = true;
  await assert.rejects(runCommand(app, ['delete-contact', 'k1'], undefined, []), /which project/);
});

test('a run deletes nothing, and one that reads a client moves no deal', async () => {
  const app = Object.assign(site(), { serviceIssue: 'DOM-7', untrusted: true });
  for (const name of ['issue', 'contact', 'message', 'conversation']) await assert.rejects(runCommand(app, [`delete-${name}`, 'x'], undefined, []), /deletes nothing/, name);
  for (const change of [['--stage', 'won'], ['--leader', 'none']]) await assert.rejects(runCommand(app, ['update-deal', 'DOM-7', ...change], undefined, []), /Only a person moves/);
  assert.deepEqual(app.calls, []);
});

test('a run that sorts a request out gets no links to the files of letters', async () => {
  const app = site();
  const file = { id: 'f1', fileName: 'brief.pdf', contentType: 'application/pdf', size: 5, author: { name: 'Ann' }, downloadUrl: 'data:,' };
  const message = { id: 'm1', direction: 'in', status: null, author: { name: 'Ann' }, body: 'See the file', files: [file] };
  app.request = async () => ({ conversation: { id: 'v1', contact, channel: 'email', subject: '', project: null, deal: null, state: 'answered', messageCount: 1 }, messages: [message] });
  const shown = async () => (await run(app, ['conversation', 'v1'])).messages[0].files[0];
  assert.equal((await shown()).download, 'data:,');
  app.sorts = 'DOM-7';
  assert.deepEqual([(await shown()).file, (await shown()).download], ['brief.pdf', undefined]);
});

test('no program is started through the queue of heavy programs either', async (t) => {
  const taken = [];
  const heavy = { take: (r) => (taken.push(r), { ready: true }), done() {}, has: () => true };
  const desk = serve(Object.assign(site(), { untrusted: true, heavy }));
  t.after(() => desk.stop());
  const { execFile } = require('node:child_process');
  const out = await new Promise((resolve) => execFile(process.execPath, [path.join(__dirname, '../src/cli.js'), 'heavy', '--', process.execPath, '-e', 'console.log("ran")'], { env: { ...process.env, DOMOVOI_RUN: desk.dir } }, (error, stdout, stderr) => resolve({ error, text: stdout + stderr })));
  assert.ok(out.error);
  assert.match(out.text, /starts no programs/);
  assert.ok(!/^ran$/m.test(out.text));
  assert.deepEqual(taken, []);
});

test('a letter goes to the correspondence of the deal with its contact', async () => {
  const app = site();
  const made = await run(app, ['start-conversation', '--deal', 'DOM-7', '--channel', 'email', '--status', 'draft'], 'Good day!');
  assert.equal(made.deal, 'DOM-7');
  const [, , body] = app.calls.at(-1);
  assert.deepEqual([body.dealId, body.contactId, body.message.status], ['uuid-1', 'k1', 'draft']);
  await assert.rejects(runCommand(site({ ...deal, contact: null }), ['start-conversation', '--deal', 'DOM-7', '--channel', 'email'], 'Hi', []), /no contact yet/);
  await run(app, ['conversations', '--deal', 'DOM-7']);
  assert.match(app.calls.at(-1)[1], /deal=uuid-1/);
});

test('the day to write again is the morning of this computer', async () => {
  const app = site();
  await run(app, ['update-deal', 'DOM-7', '--remind', '2027-03-05']);
  assert.equal(app.calls.at(-1)[2].remindAt, new Date(2027, 2, 5, 9).toISOString());
  await run(app, ['update-deal', 'DOM-7', '--remind', 'none']);
  assert.equal(app.calls.at(-1)[2].remindAt, null);
  await run(app, ['update-deal', 'DOM-7', '--title', 'Site']);
  assert.equal(app.calls.at(-1)[2].remindAt, undefined);
  for (const day of ['tomorrow', '2027-02-30']) await assert.rejects(runCommand(site(), ['update-deal', 'DOM-7', '--remind', day], '', []), /YYYY-MM-DD/, day);
});

test('the amount is a number with its currency', async () => {
  const app = site({ ...deal, amount: { value: 1500.5, currency: 'USD' } });
  assert.equal((await run(app, ['update-deal', 'DOM-7', '--amount', '1500.50 usd'])).amount, '1500.5 USD');
  assert.deepEqual(app.calls.at(-1)[2].amount, { value: 1500.5, currency: 'USD' });
  await run(app, ['update-deal', 'DOM-7', '--amount', 'none']);
  assert.equal(app.calls.at(-1)[2].amount, null);
  for (const amount of ['1500', '1,500 USD', '-5 USD', '5 dollars']) await assert.rejects(runCommand(site(), ['update-deal', 'DOM-7', `--amount=${amount}`], '', []), /1500 USD/, amount);
});

test('of what a client has sent only pictures and documents come to this computer, under names of our own', async () => {
  const files = [['f1', 'CLAUDE.md'], ['f2', 'setup.exe'], [null, 'lost.pdf']].map(([id, name]) => ({ id, name, size: 5 }));
  const app = site({ ...deal, request: { ...deal.request, files } });
  const answer = app.request;
  app.request = async (method, at, body) => (at.endsWith('/attachments') ? { attachments: files.filter((f) => f.id).map((f) => ({ id: f.id, fileName: f.name, downloadUrl: 'http://files' })) } : answer(method, at, body));
  const kept = [];
  const keep = async (file) => (kept.push(file.fileName), `/run/${file.fileName}`);
  const shown = JSON.parse(await runCommand(app, ['deal', 'DOM-7'], undefined, [], keep));
  assert.deepEqual(kept, ['attachment.md']);
  assert.deepEqual(shown.request.files, [{ name: 'CLAUDE.md', path: '/run/attachment.md' }, { name: 'setup.exe', path: null }, { name: 'lost.pdf', path: null }]);
});
