const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { COMMANDS, runCommand } = require('../src/commands');
const mcp = require('../src/mcp');

const calls = [];
// The site, as one agent sees it.
const site = (name) => ({
  rules: async () => 'Commit in English.',
  ws: async (at) => `/ws${at}`,
  async request(method, at, body) {
    calls.push({ name, method, at, body });
    return { comment: { id: 'c1', parentId: null, author: { name, kind: 'app' }, createdAt: '', body: body?.body } };
  },
});
const runner = {
  settings: () => ({ site: 'https://domovoi.example', account: {}, afterTesting: 'In Review', agents: { claude: { key: 'k', enabled: true, workStatus: 'Claude' }, codex: { key: 'k' }, antigravity: { key: '' } },
    path: [{ kind: 'groom', from: 'Backlog', agent: 'codex', to: 'Todo' }, { kind: 'work', from: 'Claude', agent: 'claude', to: 'Testing' }] }),
  tracker: async (_, agent) => ({ app: site(agent) }),
};
let server;
let dir;
const post = (agent, message, headers = {}) =>
  fetch(`http://127.0.0.1:${server.address().port}/${agent}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(message) });
const call = async (agent, name, args) => (await (await post(agent, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).json()).result;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-mcp-'));
  server = await mcp.start(runner, path.join(dir, 'files'), 0);
});
after(() => {
  server.close();
  fs.rmSync(dir, { recursive: true });
});

test('the return from Meshy goes on to the site with only the sign-in fields', async () => {
  const back = await fetch(`http://127.0.0.1:${server.address().port}/meshy/callback?code=c&state=s&extra=x`, { redirect: 'manual' });
  assert.equal(back.status, 302);
  assert.equal(back.headers.get('location'), 'https://domovoi.example/meshy/callback?code=c&state=s');
  const page = await fetch(`http://127.0.0.1:${server.address().port}/meshy/callback?code=c`, { redirect: 'manual', headers: { Origin: 'https://example.com' } });
  assert.equal(page.status, 403);
});

test('every command is a tool, and its required arguments exist', async () => {
  assert.deepEqual(Object.values(mcp.TOOLS).map((t) => t.command).sort(), Object.keys(COMMANDS).sort());
  const { result } = await (await post('claude', { jsonrpc: '2.0', id: 1, method: 'tools/list' })).json();
  for (const { name, inputSchema: { properties, required } } of result.tools) {
    for (const [arg, { description }] of Object.entries(properties)) assert.ok(description, `${name}.${arg} has no description`);
    for (const arg of required) assert.ok(properties[arg], `${name}.${arg}`);
  }
});

test('the address names the agent that acts', async () => {
  for (const agent of ['claude', 'codex']) {
    const { instructions } = (await (await post(agent, { jsonrpc: '2.0', id: 1, method: 'initialize' })).json()).result;
    assert.match(instructions, agent === 'claude' ? /you are Claude/ : /you are Codex/);
    // Its own step of the common path says where the work goes; the statuses that start runs are kept out of it.
    assert.match(instructions, agent === 'claude' ? /move the issue to "Testing"/ : /move the issue to "In Review"/);
    assert.match(instructions, /Do not put an issue you work on into "Claude":/);
    assert.match(instructions, /\n\nCommit in English\.$/, "the owner's rules");
    calls.length = 0;
    await call(agent, 'add_comment', { id: 'DOM-1', text: 'Done', reply_to: 'c0' });
    assert.deepEqual(calls, [{ name: agent, method: 'POST', at: '/ws/issues/DOM-1/comments', body: { body: 'Done', parentId: 'c0', question: undefined } }]);
  }
  assert.equal((await post('gemini', {})).status, 404);
  assert.match((await call('antigravity', 'get_workspace')).content[0].text, /Antigravity is not connected/);
});

test('web pages are kept out', async () => {
  const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
  assert.equal((await post('claude', ping)).status, 200);
  assert.equal((await post('claude', ping, { Origin: 'https://example.com' })).status, 403);
  // fetch does not let the host be set.
  const status = await new Promise((resolve) => require('node:http').get({ port: server.address().port, host: '127.0.0.1', path: '/claude', headers: { Host: 'example.com' } }, (res) => resolve(res.resume().statusCode)));
  assert.equal(status, 403);
});

test('an agent starts a 3D model the owner allowed, and a run has to show the comment', async () => {
  const sent = [];
  const app = { ws: async (at) => at, request: async (method, at, body) => {
    if (!at) return { projects: [{ id: 'p1', name: 'RUGS' }] };
    sent.push({ method, at, body });
    return { model: { identifier: 'DOM-9', stage: 'finding', isAnimation: true, versions: [] } };
  } };
  const run = Object.assign(Object.create(app), { serviceIssue: 'DOM-1' });
  const args = ['create-model', '--project', 'rugs', '--title', 'Wave', '--animation'];
  await assert.rejects(runCommand(run, args, 'Waves twice.', []), /--approval/);
  await assert.rejects(runCommand(app, args, undefined, []), /description/);
  assert.deepEqual(sent, []);
  const made = JSON.parse(await runCommand(run, [...args, '--approval', 'c7'], 'Waves twice.', []));
  assert.equal(made.id, 'DOM-9');
  await runCommand(app, args, 'Waves twice.', []); // the owner is in the chat
  const body = { projectId: 'p1', title: 'Wave', description: 'Waves twice.', isAnimation: true, isSet: undefined };
  assert.deepEqual(sent, ['c7', undefined].map((approvalId) => ({ method: 'POST', at: '/models', body: { ...body, approvalId } })));
});

test('a role asks another for a part of the work, and its own run is told to end', async () => {
  const sent = [];
  let granted = true;
  const request = { state: 'granted', role: { name: 'Artist' }, items: [{ title: 'Pig' }], issues: [{ identifier: 'DOM-5', title: 'Pig', model: true, status: { name: 'Done', type: 'completed' } }] };
  const app = { ws: async (at) => at, request: async (method, at, body) => {
    sent.push([at, body]);
    return { granted, requests: [granted ? request : { ...request, state: 'asked', issues: [] }] };
  } };
  const run = (extra) => Object.assign(Object.create(app), { serviceIssue: 'DOM-1' }, extra);
  const items = [{ title: 'Pig', task: 'From four sides.' }];
  const ask = async (who, id, ...more) => JSON.parse(await runCommand(who, ['ask', id, '--role', 'Artist', ...more], JSON.stringify(items), []));
  const work = run();
  const asked = await ask(work, 'dom-1');
  assert.deepEqual(sent, [['/issues/dom-1/requests', { role: 'Artist', items, approvalId: undefined }]]);
  assert.deepEqual(asked.requests, [{ role: 'Artist', state: 'granted', results: [{ id: 'DOM-5', title: 'Pig', model: true, status: 'Done', done: true }] }]);
  assert.match(asked.next, /Finish and leave your work/);
  assert.ok(work.asked);
  const groom = run({ grooms: true });
  assert.match((await ask(groom, 'DOM-1')).next, /move it on/);
  const other = run();
  await ask(other, 'DOM-2');
  assert.ok(!other.asked, 'the run is not about that issue');

  granted = false;
  const unsure = await ask(run(), 'DOM-1', '--approval', 'c7');
  assert.equal(sent.at(-1)[1].approvalId, 'c7');
  assert.deepEqual(unsure.requests, [{ role: 'Artist', state: 'waits for the owner', items: ['Pig'] }]);
  assert.match(unsure.next, /owner has decided/);

  granted = true;
  const again = run();
  await runCommand(again, ['send-back', 'DOM-5'], 'The tail is missing.', []);
  assert.deepEqual(sent.at(-1), ['/issues/DOM-5/request/return', { comment: 'The tail is missing.' }]);
  assert.ok(again.asked, 'its own issue waits again');
  sent.length = 0;
  await assert.rejects(runCommand(run(), ['ask', 'DOM-1', '--role', 'Artist'], 'a pig', []), /JSON/);
  await assert.rejects(runCommand(run(), ['ask', 'DOM-1'], '[]', []), /--role/);
  assert.deepEqual(sent, []);
});

test('wrong arguments do not reach the site', async () => {
  calls.length = 0;
  for (const [name, args, reason] of [
    ['add_comment', { id: 'DOM-1' }, /"text" is missing/],
    ['update_issue', { id: 'DOM-1', add_label: 'bug' }, /array of strings/],
    ['update_issue', { id: 'DOM-1', state: 'Done' }, /no argument "state"/],
    ['add_comment', { id: 'DOM-1', text: 'x', attach: ['after.png'] }, /absolute path/],
    ['add_comment', { id: 'DOM-1', text: 'x', attach: [path.join(dir, 'none.png')] }, /There is no file/],
  ]) {
    const { isError, content } = await call('claude', name, args);
    assert.ok(isError);
    assert.match(content[0].text, reason);
  }
  assert.deepEqual(calls, []);
});

test('all three MCP routes expose the native Tripo and Meshy schemas and forward structured arguments', async () => {
  const schema = { name: 'tripo_text_to_model', inputSchema: { type: 'object', properties: { prompt: { type: 'string' } } } };
  const mesh = { name: 'meshy_rig_model', inputSchema: { type: 'object', properties: { input_task_id: { type: 'string' } } } };
  const sent = [];
  const app = (agent) => ({
    ws: async (at) => at,
    request: async (method, at, body) => {
      if (at === '/services') return { services: [{ service: 'tripo' }, { service: 'meshy' }] };
      assert.equal(at, '/services/run');
      if (body.tool === 'tripo_tools') return { tools: [schema] };
      if (body.tool === 'meshy_tools') return { tools: [mesh] };
      sent.push({ agent, body });
      return { content: [{ type: 'text', text: 'task-1' }] };
    },
  });
  const original = { ...runner };
  try {
    runner.settings = () => ({ ...original.settings(), agents: { ...original.settings().agents, antigravity: { key: 'k' } } });
    runner.tracker = async (_, agent) => ({ app: app(agent) });
    for (const agent of ['claude', 'codex', 'antigravity']) {
      const { result } = await (await post(agent, { id: 5, method: 'tools/list' })).json();
      const exposed = result.tools.find((t) => t.name === schema.name).inputSchema.properties;
      assert.deepEqual(exposed.prompt, schema.inputSchema.properties.prompt);
      assert.equal(exposed.domovoi_preview.type, 'boolean');
      for (const name of ['meshy_rig_model', 'meshy', 'scenario_train', 'scenario_generate']) assert.ok(result.tools.some((t) => t.name === name));
      assert.equal(result.tools.find((t) => t.name === mesh.name).inputSchema.properties.domovoi_issue.type, 'string');
      const args = { prompt: 'Barn', texture: false };
      assert.equal((await call(agent, schema.name, { ...args, domovoi_issue: 'DOM-3', domovoi_preview: false })).content[0].text, 'task-1');
      assert.deepEqual(sent.pop(), { agent, body: { tool: 'tripo', name: schema.name, arguments: args, issue: 'DOM-3', preview: false } });
      await call(agent, mesh.name, { input_task_id: 'cow', domovoi_issue: 'DOM-4' });
      assert.deepEqual(sent.pop(), { agent, body: { tool: 'meshy', name: mesh.name, arguments: { input_task_id: 'cow' }, issue: 'DOM-4', preview: undefined } });
    }
  } finally {
    Object.assign(runner, original);
  }
});

test('a native run is limited to services, saves files inside the sandbox and closes with the run', async () => {
  const app = { ws: async (at) => at, request: async (method, at, body) => {
    if (at === '/services') return { services: [] };
    assert.deepEqual(body, { tool: 'elevenlabs_sound', text: 'Wind', seconds: 3 });
    return { fileName: 'audio.mp3', base64: Buffer.from('sound').toString('base64') };
  } };
  const run = mcp.forRun('codex', app, dir);
  const route = new URL(run.url).pathname.slice(1);
  const { result } = await (await post(route, { id: 6, method: 'tools/list' })).json();
  assert.ok(result.tools.some((t) => t.name === 'gemini_image'));
  assert.ok(!result.tools.some((t) => t.name === 'get_issue'));
  const denied = await (await post(route, { id: 7, method: 'tools/call', params: { name: 'add_comment' } })).json();
  assert.equal(denied.error.code, -32602);
  const reply = await call(route, 'elevenlabs_sound', { seconds: 3, text: 'Wind' });
  const file = JSON.parse(reply.content[0].text).path;
  assert.ok(file.startsWith(dir + path.sep));
  assert.equal(fs.readFileSync(file, 'utf8'), 'sound');
  run.close();
  assert.equal((await post(route, { id: 8, method: 'ping' })).status, 404);
});

test('the CLI uses the same tools, never prints binary data, and does not retry failed generations', async () => {
  const { runCommand, keeper } = require('../src/commands');
  const sent = [];
  const app = { ws: async (at) => at, request: async (method, at, body) => {
    sent.push(body);
    if (body.tool === 'gemini_image') return { fileName: 'image.png', base64: 'd2luZA==' };
    if (body.tool === 'tripo') return { structuredContent: { task: { status: 'running' } } };
    throw new Error('limit');
  } };
  const file = JSON.parse(await runCommand(app, ['gemini-image'], 'Farm', [], keeper(dir)));
  assert.equal(fs.readFileSync(file.path, 'utf8'), 'wind');
  const status = JSON.parse(await runCommand(app, ['tripo', '--tool', 'tripo_get_model_task'], '{"task_id":"1"}', []));
  assert.equal(status.task.status, 'running');
  await assert.rejects(runCommand(app, ['elevenlabs-sound', '--seconds', '5'], 'Rain', []), /limit/);
  assert.deepEqual(sent, [
    { tool: 'gemini_image', text: 'Farm' },
    { tool: 'tripo', name: 'tripo_get_model_task', arguments: { task_id: '1' } },
    { tool: 'elevenlabs_sound', text: 'Rain', seconds: 5 },
  ]);
});

test('headless MCP is scoped to the session, with no tracker-wide permissions', () => {
  const agents = require('../src/agents');
  const options = { toolsUrl: 'http://127.0.0.1:13036/run', mode: 'workspace', runDir: dir, folder: dir };
  const { args } = agents.claude.command(options);
  assert.equal(JSON.parse(args[args.indexOf('--mcp-config') + 1]).mcpServers.game_tools.url, options.toolsUrl);
  assert.ok(agents.codex.command(options).args.includes('mcp_servers.game_tools.url="' + options.toolsUrl + '"'));
  assert.ok(!args.includes('WebSearch'));
  assert.ok(!agents.codex.command(options).args.includes('--search'));
  assert.ok(agents.claude.command({ ...options, research: true }).args.includes('WebSearch'));
  assert.ok(agents.codex.command({ ...options, research: true }).args.includes('--search'));
  const agy = agents.antigravity.command(options).args;
  const allow = JSON.parse(agy[agy.indexOf('--settings') + 1]).permissions.allow;
  for (const name of ['tripo_text_to_model', 'tripo_generate_pbr', 'meshy_animate_model', 'meshy_download_model', 'scenario_job']) assert.ok(allow.includes('mcp(domovoi/' + name + ')'));
  assert.ok(!allow.includes('mcp(domovoi/*)'));
});

test('Tripo transfers the selected image and export without giving signed addresses to agents', async () => {
  const { runCommand } = require('../src/commands');
  const png = path.join(dir, 'reference.png');
  const bytes = Buffer.from('89504e470d0a1a0a', 'hex');
  fs.writeFileSync(png, bytes);
  const grant = { object_key: 'asset', upload_url: 'https://cdn.example/upload?signature', required_headers: { 'X-Test': '1' } };
  const app = { ws: async (at) => at, request: async (method, at, body) => {
    if (body.name === 'tripo_get_model_export') return { content: [{ type: 'text', text: JSON.stringify({ export: { format: 'glb', download_url: 'https://cdn.example/export?signature' } }) }] };
    assert.deepEqual(body.arguments, { size_bytes: 8, content_type: 'image/png' });
    return { structuredContent: { upload_grant: grant } };
  } };
  const original = global.fetch;
  try {
    global.fetch = async (url, init) => {
      assert.equal(url.href, grant.upload_url);
      assert.equal(init.redirect, 'error');
      assert.equal(init.headers.get('X-Test'), '1');
      assert.deepEqual(init.body, bytes);
      return { ok: true };
    };
    const uploaded = await runCommand(app, ['tripo-upload'], undefined, [{ copy: png }]);
    assert.deepEqual(JSON.parse(uploaded), { image_key: 'asset' });
    const reply = await runCommand(app, ['tripo', '--tool', 'tripo_get_model_export'], '{}', [], async (file) => {
      assert.equal(file.fileName, 'model.glb');
      assert.equal(file.redirect, 'error');
      return '/output/model.glb';
    });
    assert.match(reply, /model.glb/);
    assert.doesNotMatch(reply, /signature/);
  } finally {
    global.fetch = original;
  }

  const run = mcp.forRun('claude', app, dir);
  const endpoint = new URL(run.url).pathname.slice(1);
  const blocked = await (await post(endpoint, { id: 1, method: 'tools/call', params: { name: 'upload_tripo_image', arguments: { attach: [png] } } })).json();
  assert.equal(blocked.error.code, -32602);
  run.close();
});


test('the run binds service requests to its issue, and an estimate never triggers a second call', async () => {
  const sent = [];
  const app = { serviceIssue: 'DOM-8', ws: async (at) => at, request: async (method, at, body) => {
    sent.push(JSON.parse(JSON.stringify(body)));
    return body.preview ? { status: 'estimate', cost: 5 } : { structuredContent: { task: 'new' } };
  } };
  const run = mcp.forRun('claude', app, dir);
  const route = new URL(run.url).pathname.slice(1);
  try {
    const estimate = await call(route, 'meshy_rig_model', { input_task_id: 'cow', domovoi_issue: 'DOM-99', domovoi_preview: true });
    assert.equal(estimate.structuredContent.status, 'estimate');
    const made = await call(route, 'tripo_generate_pbr', { model_id: 'house', domovoi_issue: 'DOM-22' });
    assert.equal(made.structuredContent.task, 'new');
    const { runCommand } = require('../src/commands');
    await runCommand(app, ['scenario-generate', '--model', 'base', '--seed', '5', '--preview'], 'cow', []);
    assert.deepEqual(sent, [
      { tool: 'meshy', name: 'meshy_rig_model', arguments: { input_task_id: 'cow' }, issue: 'DOM-8', preview: true },
      { tool: 'tripo', name: 'tripo_generate_pbr', arguments: { model_id: 'house' }, issue: 'DOM-8' },
      { tool: 'scenario_generate', model: 'base', seed: 5, preview: true, text: 'cow', issue: 'DOM-8' },
    ]);
  } finally { run.close(); }
});

test('Meshy and Scenario downloads keep signed addresses from agents and Scenario uses only its hosts', async () => {
  const { runCommand } = require('../src/commands');
  const app = { ws: async (at) => at, request: async (method, at, body) => body.tool === 'meshy' ?
    { structuredContent: { url: 'https://assets.meshy.ai/model.fbx?token', format: 'fbx' } } :
    { asset: { url: 'https://' + body.asset + '/image.png?token' } } };
  const keep = async (file) => {
    assert.equal(file.redirect, 'error');
    return '/run/' + file.fileName;
  };
  const invoke = (args, input) => runCommand(app, args, input, [], keep);
  const reply = await invoke(['meshy', '--tool', 'meshy_download_model'], '{"task_id":"done"}');
  assert.equal(JSON.parse(JSON.parse(reply)[0].text).path, '/run/model.fbx');
  assert.doesNotMatch(reply, /token/);
  await assert.rejects(invoke(['meshy', '--tool', 'tripo_get_model_export'], '{}'), /domovoi meshy/);
  assert.equal(JSON.parse(await invoke(['scenario-asset', '--asset', 'cdn.scenario.com'])).path, '/run/asset.png');
  await assert.rejects(invoke(['scenario-asset', '--asset', '127.0.0.1']), /host/);
});

test('a Telegram post takes its channels by name and its attached files as media', async () => {
  const sent = [];
  const post = { identifier: 'DOM-5', title: 'Hi', project: null, stage: 'draft', publishAt: null, selfPublish: false, targets: [], content: { text: 'Hi' } };
  const app = { ws: async (at) => at, request: async (method, at, body) => {
    if (at === '/telegram') return { channels: [{ id: 'ch1', title: 'News', username: 'farm_news' }, { id: 'ch2', title: 'Chat', username: '' }] };
    if (at === '') return { projects: [{ id: 'p1', name: 'Farm' }] };
    sent.push({ method, at, body });
    if (at.endsWith('/attachments')) return { upload: { id: 'u1', partSize: 1, parts: [] } };
    if (at.endsWith('/complete')) return { attachment: { id: 'a1' } };
    return at === '/posts' ? { identifier: 'DOM-5', post } : post;
  } };
  const file = path.join(dir, 'cow.png');
  fs.writeFileSync(file, '');
  const files = [{ path: 'cow.png', copy: file }];
  await assert.rejects(runCommand(app, ['update-post', 'DOM-5'], 'Hi', files), /--media photo=cow.png/);
  await assert.rejects(runCommand(app, ['update-post', 'DOM-5', '--channel', '@nope'], 'Hi', []), /no Telegram channel "@nope"/);
  assert.deepEqual(sent, []);
  const args = ['create-post', '--project', 'farm', '--channel', '@FARM_NEWS', '--channel', 'chat', '--media', 'photo=cow.png', '--media', 'document=a0', '--spoiler', 'cow.png', '--silent', 'yes', '--publish-at', '2026-12-24T09:00:00Z'];
  assert.equal(JSON.parse(await runCommand(app, args, '<b>Hi</b>', files)).id, 'DOM-5');
  assert.deepEqual(sent.filter((s) => !s.at.includes('/attachments')), [
    { method: 'POST', at: '/posts', body: { title: undefined, projectId: 'p1', content: { text: '<b>Hi</b>', silent: true }, publishAt: '2026-12-24T09:00:00Z', channelIds: ['ch1', 'ch2'] } },
    { method: 'PUT', at: '/issues/DOM-5/post', body: { content: { media: [{ attachmentId: 'a1', kind: 'photo', spoiler: true }, { attachmentId: 'a0', kind: 'document', spoiler: false }] } } },
  ]);
  sent.length = 0;
  await runCommand(app, ['post-submit', 'DOM-5'], undefined, []);
  assert.deepEqual(sent, [{ method: 'POST', at: '/issues/DOM-5/post/submit', body: undefined }]);
});

test('a published Telegram post is taken back, repeated and read with its numbers', async () => {
  const sent = [];
  const target = { channelId: 'ch1', title: 'News', state: 'sent', url: 'https://t.me/farm_news/7', error: '', sentAt: '2026-12-20T10:00:00Z', reactions: { '👍': 3 }, comments: 2 };
  const post = { identifier: 'DOM-5', title: 'Hi', project: null, stage: 'published', publishAt: null, selfPublish: true, targets: [target], content: { text: 'Hi' } };
  const app = { ws: async (at) => at, request: async (method, at, body) => {
    if (at === '/telegram') return { channels: [{ id: 'ch1', title: 'News', username: 'farm_news' }] };
    if (at === '') return { projects: [{ id: 'p1', name: 'Farm' }] };
    sent.push({ method, at, body });
    if (at.startsWith('/posts')) return { posts: [post] };
    if (at.endsWith('/comments')) return { comments: [{ author: 'Ann', text: 'Nice' }] };
    if (at.endsWith('/members?days=7')) return { days: [{ day: '2026-12-20', members: 120 }] };
    return at.endsWith('/repeat') ? { identifier: 'DOM-6', post: { ...post, identifier: 'DOM-6', stage: 'draft' } } : post;
  } };
  const [brief] = JSON.parse(await runCommand(app, ['posts'], undefined, []));
  assert.deepEqual(brief.channels[0], { id: 'ch1', title: 'News', state: 'sent', url: 'https://t.me/farm_news/7', sentAt: '2026-12-20T10:00:00Z', reactions: { '👍': 3 }, comments: 2 });
  assert.equal(brief.text, undefined);
  assert.equal(JSON.parse(await runCommand(app, ['posts', '--full'], undefined, []))[0].text, 'Hi');
  assert.equal(JSON.parse(await runCommand(app, ['post-comments', 'DOM-5'], undefined, []))[0].text, 'Nice');
  assert.equal(JSON.parse(await runCommand(app, ['telegram-members', '--channel', '@farm_news', '--days', '7'], undefined, []))[0].members, 120);
  sent.length = 0;
  await runCommand(app, ['post-unpublish', 'DOM-5'], undefined, []);
  await runCommand(app, ['delete-post', 'DOM-5'], undefined, []);
  assert.equal(JSON.parse(await runCommand(app, ['repeat-post', 'DOM-5', '--project', 'none', '--channel', 'News', '--publish-at', '2026-12-24T09:00:00Z'], undefined, [])).id, 'DOM-6');
  assert.deepEqual(sent, [
    { method: 'POST', at: '/issues/DOM-5/post/unpublish', body: undefined },
    { method: 'DELETE', at: '/issues/DOM-5/post', body: undefined },
    { method: 'POST', at: '/issues/DOM-5/post/repeat', body: { title: undefined, projectId: null, channelIds: ['ch1'], publishAt: '2026-12-24T09:00:00Z' } },
  ]);
});

test('an agent sees what the computers have and asks for it in an issue', async () => {
  const { runCommand } = require('../src/commands');
  const sent = [];
  const issue = { identifier: 'DOM-1', title: 'Pig', description: '', status: { name: 'Todo' }, priority: 0, labels: [], requires: ['macOS', 'Unreal 5.9'], dueDate: null };
  const app = {
    ws: async (at) => at,
    request: async (method, at, body) => {
      if (method === 'PATCH') sent.push(body);
      if (at === '/automation') return { computers: [{ name: 'Mac', os: 'macos', tags: ['Unreal 5.9'] }, { name: 'Old', os: null }] };
      if (at === '/roles') return { roles: [{ skill: 'lead', name: 'Lead', enabled: true }, { skill: 'artist', name: 'Artist', summary: 'Pictures.', projectId: null, enabled: true }] };
      if (at) return { issue };
      return { viewer: { name: 'Claude' }, workspace: { key: 'DOM' }, statuses: [], projects: [], labels: [], members: [] };
    },
  };
  const run = async (...args) => JSON.parse(await runCommand(app, args, undefined, []));
  assert.deepEqual((await run('workspace')).computers, [{ name: 'Mac', system: 'macOS', tags: ['Unreal 5.9'] }, { name: 'Old', system: null, tags: [] }]);
  assert.deepEqual((await run('update', 'DOM-1', '--requires', 'macOS', '--requires', 'Unreal 5.9')).requires, ['macOS', 'Unreal 5.9']);
  await run('update', 'DOM-1', '--requires', 'none');
  assert.deepEqual((await run('workspace')).roles, [{ name: 'Artist', project: null, summary: 'Pictures.' }]);
  await run('update', 'DOM-1', '--role', 'Artist');
  await run('update', 'DOM-1', '--role', 'none');
  assert.deepEqual(sent, [{ requires: ['macOS', 'Unreal 5.9'] }, { requires: [] }, { role: 'Artist' }, { role: null }]);
});

test('only a run can say that its image tool is out of its limit', async () => {
  const told = [];
  const app = { outOfPictures: (minutes) => told.push(minutes) };
  assert.match(await runCommand(app, ['pictures-limit', '--minutes', '212'], undefined, []), /starts you again/);
  await runCommand(app, ['pictures-limit'], undefined, []);
  for (const wrong of ['0', '3h', '-5', '99999']) await assert.rejects(runCommand(app, ['pictures-limit', `--minutes=${wrong}`], undefined, []), /whole number/);
  assert.deepEqual(told, [212, 0]);
});
