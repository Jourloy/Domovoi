const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');
const { once } = require('node:events');

// The runner keeps its files in Electron's folder: here it is a temporary one.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-runner-'));
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? { app: { getPath: () => dir, getVersion: () => '0.0.0' }, safeStorage: {} } : load(name, ...rest));
const { DomovoiApp } = require('../src/domovoi');
const { Runner } = require('../src/runner');
const evaluations = require('../src/evaluations');
const work = require('../src/work');
const criteria = require('../../backend/src/criteria.json');
after(() => fs.rmSync(dir, { recursive: true }));

const runner = () => {
  const r = Object.assign(new Runner(path.join(__dirname, '../prompts')), { site: { criteria }, save() {}, report() {} });
  r.leases.read = async () => {}; // leases have tests of their own
  r.withRules = async (app, project, agent, runDir, prompt) => prompt; // so have the owner's rules
  return r;
};
const settings = { agents: { claude: {}, codex: {} }, paths: {} };
// Settings where the Farm project follows these steps.
const on = (...steps) => ({ ...settings, paths: { Farm: steps } });
const step = (kind, agent, from, to = 'In Review', extra = {}) => ({ kind, agent, from, to, members: [], progress: '', progressId: null, ...extra });
const person = { name: 'Claude', id: 'c' };
const model = { identifier: 'DOM-1', title: 'Pig', updatedAt: '2026-01-01T10:00:00Z', stageAt: '2026-01-01T10:00:00Z', agentModel: '', questionId: null, project: { name: 'Farm' }, assignee: { id: 'x' } };
const part = (number, extra) => ({ number, title: `Part ${number}`, assignee: person, model: '', doneAt: null, ...extra });
const staged = async (models) => {
  const site = new DomovoiApp('http://site', 'key');
  site.slug = 'ws';
  site.request = async () => ({ models });
  return (await site.staged('model', ['Farm'])).map((v) => ({ ...v, agent: { c: 'claude', x: 'codex' }[v.assignee] }));
};

test('each unfinished part of a 3D model is a job of its own with its own conversation', async () => {
  const list = await staged([{ ...model, stage: 'parts', parts: [part(1, { doneAt: '2026-01-01T11:00:00Z' }), part(2, { model: 'opus' }), part(3)] }]);
  const r = runner();
  const jobs = r.projectJobs(settings, ['claude', 'codex'], 'Farm', [], list);
  assert.deepEqual(jobs.map((j) => [j.id, j.agent, j.runsOn, j.template, j.vars.part]), [['DOM-1#2', 'claude', 'opus', 'model-parts', 2], ['DOM-1#3', 'claude', '', 'model-parts', 3]]);
  assert.ok(jobs.every((j) => j.apart === model.stageAt));
  r.running.set('DOM-1#2', {});
  assert.deepEqual(r.projectJobs(settings, ['claude'], 'Farm', [], list).map((j) => j.id), ['DOM-1#3']);
});

test('one style sheet and plan lead to independent modeling jobs, even with the same builder', async () => {
  const site = new DomovoiApp('http://site', 'key');
  site.slug = 'ws';
  site.request = async (_, url) => {
    const stages = new URL(url, site.site).searchParams.getAll('stage');
    assert.ok(stages.includes('asset_plan') && !stages.includes('assets'));
    return { models: [{ ...model, isSet: true, stage: 'asset_plan' }] };
  };
  const jobs = (list) => runner().projectJobs(settings, ['codex', 'claude'], 'Farm', [], list);
  const [reference] = jobs(await staged([{ ...model, isSet: true, stage: 'references' }]));
  assert.match(runner().task(reference), /shared style reference/);
  const [plan] = jobs((await site.staged('model', ['Farm'])).map(v => ({ ...v, agent: 'codex' })));
  assert.match(runner().task(plan), /domovoi model-assets DOM-1/);
  const models = ['DOM-2', 'DOM-3'].map(identifier => ({ ...model, identifier, setIdentifier: 'DOM-1', stage: 'modeling', assignee: person }));
  assert.deepEqual(jobs(await staged(models)).map(j => [j.id, j.agent, j.template]), [
    ['DOM-2', 'claude', 'model-modeling'], ['DOM-3', 'claude', 'model-modeling'],
  ]);
});

test('the set planner sees the requests, sends the observed stage time and shares the approved picture', async () => {
  const { runCommand } = require('../src/commands');
  const set = { ...model, isSet: true, stage: 'asset_plan', requestedAssets: ['Copper kettle'], assetCount: 2,
    workers: [], parts: [], files: [], versions: [{ stage: 'references', body: '![style](attachment:sheet)' }] };
  const input = { stageAt: set.stageAt, assets: [{ title: 'Kettle', description: 'Copper' }, { title: 'Mug', description: 'Blue' }] };
  const site = { ws: async url => url, request: async (method, url, body) => {
    if (url.endsWith('/attachments')) return { attachments: [{ id: 'sheet' }, { id: 'old' }] };
    if (url.endsWith('/comments')) return { comments: [] };
    if (method === 'POST') {
      assert.equal(url, '/models/DOM-1/assets');
      assert.deepEqual(body, input);
      return { model: { ...set, stage: 'assets', assets: [{ identifier: 'DOM-2' }, { identifier: 'DOM-3' }] } };
    }
    return { model: url.endsWith('DOM-1') ? set : { ...set, isSet: false, setIdentifier: 'DOM-1', variantOf: 'DOM-9', stage: 'modeling' } };
  } };
  const read = async id => JSON.parse(await runCommand(site, ['model', id], undefined, [], async file => file.id));
  const plan = await read('DOM-1');
  assert.deepEqual(plan.requestedAssets, set.requestedAssets);
  assert.equal(plan.assetCount, 2);
  assert.equal(plan.stageAt, input.stageAt);
  await assert.rejects(runCommand(site, ['model-assets', 'DOM-1'], '[]', []), /stageAt/);
  const started = JSON.parse(await runCommand(site, ['model-assets', 'DOM-1'], JSON.stringify(input), []));
  assert.equal(started.assets.length, 2);
  const child = await read('DOM-2');
  assert.equal(child.setIdentifier, 'DOM-1');
  assert.equal(child.variantOf, 'DOM-9');
  assert.ok(!('variantOf' in plan));
  // The sheet of the set is not the asset's own drawing. A server that does not mark it has only that one.
  assert.equal(child.styleReferences, '![style](attachment:sheet)');
  assert.equal(child.references, null);
  assert.ok(!('styleReferences' in plan));
  assert.deepEqual(child.files.map(f => f.path), ['sheet']);
});

test('only human mentions and replies to agent threads start comment jobs in any status', async () => {
  const ours = new Map([['c', 'claude'], ['x', 'codex']]);
  const reply = { id: 'report', user: person };
  const queued = async (status, { evaluateProject = false, video, ...comment } = {}) => {
    const r = runner();
    const config = on(step('groom', 'codex', 'Backlog', 'Todo'), step('work', 'codex', 'Codex'));
    const issue = { ...model, state: { name: status }, evaluateProject, video };
    const item = { id: 'new', body: 'Follow up', user: {}, mentions: [], issue, createdAt: model.updatedAt, ...comment };
    await r.collectComments(settings, { comments: async () => [item] }, ['Farm'], ours);
    return r.projectJobs(config, ['claude', 'codex'], 'Farm', [], []).map((j) => [j.kind, j.agent, j.comments[0].thread]);
  };
  for (const status of ['Backlog', 'Codex', 'In Progress', 'Testing', 'In Review', 'Done']) {
    assert.deepEqual(await queued(status), []);
    assert.deepEqual(await queued(status, { parent: { id: 'note', user: { id: 'human' } } }), []);
    assert.deepEqual(await queued(status, { parent: reply }), [['comment', 'claude', 'report']]);
    assert.deepEqual(await queued(status, { mentions: [person] }), [['comment', 'claude', 'new']]);
    assert.deepEqual(await queued(status, { parent: reply, mentions: [{ id: 'x' }] }), [['comment', 'codex', 'report']]);
    assert.deepEqual(await queued(status, { parent: reply, mentions: [{ id: 'offline' }] }), []);
    assert.deepEqual(await queued(status, { user: { app: true }, mentions: [person] }), []);
  }
  assert.deepEqual(await queued('Done', { evaluateProject: true, parent: reply }), [['comment', 'claude', 'report']]);
  assert.deepEqual(await queued('Done', { evaluateProject: true, mentions: [person] }), [['comment', 'claude', 'new']]);
  const video = { stage: 'published', stageAt: '2025-12-31T12:00:00Z' };
  assert.deepEqual(await queued('Done', { video, parent: reply }), [['comment', 'claude', 'report']]);
  assert.deepEqual(await queued('In Progress', { video: { ...video, stage: 'production', assignee: person } }), []);
  assert.deepEqual(await queued('Done', { evaluateProject: true }), []);
  for (const status of ['Canceled', 'Duplicate']) assert.deepEqual(await queued(status, { parent: reply, mentions: [person] }), []);
  assert.deepEqual(await queued('In Progress', { evaluateProject: true, parent: reply }), []);
});

test('work in an agent status waits for an answer even when a teammate comments', async () => {
  const r = runner();
  const config = on(step('work', 'codex', 'Codex'));
  const issue = { ...model, state: { name: 'Codex' }, asks: true };
  const item = { id: 'chat', body: 'Thanks', user: {}, mentions: [], issue, createdAt: model.updatedAt };
  await r.collectComments(config, { comments: async () => [item] }, ['Farm'], new Map([['x', 'codex']]));
  assert.deepEqual(r.state.pending, {});
  const jobs = () => r.projectJobs(config, ['codex'], 'Farm', [issue], []).map((j) => j.kind);
  assert.deepEqual(jobs(), []);
  r.state.givenUp[issue.identifier] = issue.updatedAt;
  assert.deepEqual(jobs(), []);
  issue.updatedAt = '2026-01-02T00:00:00Z'; // Editing a failed task still requests a retry.
  assert.deepEqual(jobs(), ['work']);
  delete r.state.givenUp[issue.identifier];
  issue.asks = false;
  assert.deepEqual(jobs(), ['work']);
});

test('a Telegram post is worked on by its own prompt', () => {
  const r = runner();
  const config = on(step('work', 'codex', 'Codex'));
  const issue = { ...model, state: { name: 'Codex' }, kind: 'post', light: true };
  const [job] = r.projectJobs(config, ['codex'], 'Farm', [issue], []);
  assert.equal(job.template, 'post');
  assert.match(r.task(job), new RegExp(`domovoi post-submit ${issue.identifier}`));
});

test('an approved Telegram post waits for its time, not for an agent', () => {
  const r = runner();
  const config = on(step('work', 'codex', 'Todo'));
  const issue = { ...model, state: { name: 'Todo' }, kind: 'post', light: true };
  for (const postStage of ['scheduled', 'published', 'failed']) assert.deepEqual(r.projectJobs(config, ['codex'], 'Farm', [{ ...issue, postStage }], []), []);
  assert.equal(r.projectJobs(config, ['codex'], 'Farm', [{ ...issue, postStage: 'draft' }], [])[0].template, 'post');
});

test('queued comments stay with their agent and old unaddressed comments stay idle', () => {
  const r = runner();
  r.state.pending['DOM-1'] = { project: 'Farm', status: 'In Progress', comments: [
    { thread: 'chat', body: 'Thanks', agent: null },
    { thread: 'report', body: 'Fix it', agent: 'claude' },
    { thread: 'note', body: 'Explain it', agent: 'codex' },
  ] };
  const jobs = (agents) => r.projectJobs(on(step('groom', 'codex', 'Backlog', 'Todo')), agents, 'Farm', [], []).map((j) => [j.agent, j.comments.map((c) => c.thread)]);
  assert.deepEqual(jobs(['codex']), [['codex', ['note']]]);
  assert.deepEqual(jobs(['claude', 'codex']), [['claude', ['report']]]);
});

test('stopped parts ignore team discussion and resume on a reply to the agent', async () => {
  const list = await staged([{ ...model, stage: 'parts', parts: [part(1), part(2)] }]);
  const r = runner();
  r.state.videos = { 'DOM-1#1': model.stageAt, 'DOM-10#1': model.stageAt };
  const jobs = () => r.projectJobs(settings, ['claude'], 'Farm', [], list).map((j) => j.id);
  assert.deepEqual(jobs(), ['DOM-1#2']);
  const comment = { id: 'k', body: 'Go on', createdAt: '2026-01-01T12:00:00Z', user: {}, mentions: [], parent: null, issue: { identifier: 'DOM-1', title: 'Pig', state: { name: '' }, project: { name: 'Farm' }, model: { stage: 'parts', stageAt: model.stageAt, assignee: { id: 'x' } } } };
  r.state.commentsSince = '2026-01-01T00:00:00Z';
  const collect = () => r.collectComments(settings, { comments: async () => [comment] }, ['Farm'], new Map([['c', 'claude'], ['x', 'codex']]));
  await collect();
  assert.equal(r.state.commentsSince, comment.createdAt);
  assert.deepEqual(jobs(), ['DOM-1#2']);
  comment.parent = { id: 'question', user: person };
  comment.createdAt = '2026-01-01T12:01:00Z';
  await collect();
  assert.deepEqual(jobs(), ['DOM-1#1', 'DOM-1#2']);
  assert.deepEqual(Object.keys(r.state.videos), ['DOM-10#1']);
  assert.deepEqual(r.state.pending, {}); // the orchestrator is not started for it
});

test('a run is stopped when the decision that started it is taken back', async () => {
  const r = runner();
  const stopped = [];
  r.stop = (id) => stopped.push(id);
  r.running.set('DOM-1', { id: 'DOM-1', kind: 'model', stageAt: '2026-01-01T10:00:00Z' });
  r.running.set('DOM-2#1', { id: 'DOM-2#1', kind: 'model', stageAt: '2026-01-01T10:00:00Z' });
  r.running.set('DOM-3', { id: 'DOM-3', kind: 'model', stageAt: '2026-01-01T10:00:00Z' });
  const undone = { 'DOM-1': null, 'DOM-2': '2026-01-01T10:05:00Z', 'DOM-3': '2026-01-01T09:00:00Z' };
  await r.stopUndone({ stageOf: async (_, id) => ({ undoneAt: undone[id] }) });
  assert.deepEqual(stopped, ['DOM-2#1']);
});

test('a run is stopped when its stage or report goes to another agent, not when the stage moves on', () => {
  const r = Object.assign(runner(), { mine: { claude: 'c', codex: 'x' } });
  const stopped = [];
  r.stop = (id, why) => stopped.push([id, why]);
  const item = (identifier, stage, assignee, extra) => ({ ...model, kind: 'model', identifier, stage, assignee, agent: { c: 'claude', x: 'codex' }[assignee], ...extra });
  const before = [
    item('DOM-1', 'references', 'x'),
    item('DOM-2', 'references', 'x'),
    item('DOM-3', 'parts', 'x', { part: 1 }), item('DOM-3', 'parts', 'x', { part: 2 }),
    item('DOM-4', 'worker', 'x', { kind: 'build', taskIndex: 0 }), item('DOM-5', 'worker', 'x', { kind: 'build', taskIndex: 0 }),
    item('DOM-6', 'model_check', 'x'),
  ];
  for (const job of r.projectJobs(settings, ['codex'], 'Farm', [], before)) r.running.set(job.id, job);
  for (const id of ['a', 'b', 'c']) r.running.set(id, { id, kind: 'analysis', agent: 'codex' });
  const reports = [{ id: 'a', agentId: 'c' }, { id: 'b', agentId: 'x' }, { id: 'c', agentId: null }];
  r.stopReplaced(before, reports.slice(1));
  assert.deepEqual(stopped, []);
  r.stopReplaced([
    item('DOM-1', 'references', 'person'),
    item('DOM-2', 'modeling', 'c'),
    item('DOM-3', 'parts', 'x', { part: 1 }), item('DOM-3', 'parts', 'c', { part: 2 }),
    item('DOM-4', 'worker', 'c', { kind: 'build', taskIndex: 0 }), item('DOM-5', 'worker', 'c', { kind: 'build', taskIndex: 1 }),
    item('DOM-6', 'model_check', 'c'),
  ], reports);
  const ids = stopped.map(([id]) => id);
  assert.deepEqual(ids.filter((id) => !id.includes('#e')), ['DOM-1', 'DOM-3#2', 'DOM-4', 'a']);
  assert.equal(ids.filter((id) => id.startsWith('DOM-6#e')).length, criteria.model.length);
  assert.ok(stopped.every(([, why]) => why === 'given to another agent'));
});

test('a stage of a model is told the role it is done in', async () => {
  const r = runner();
  const jobs = (v) => r.projectJobs(settings, ['codex'], 'Farm', [], [v]);
  const role = { id: 'r1', name: 'Lead', skill: 'lead' };
  const [brief] = await staged([{ ...model, stage: 'brief', role }]);
  const [job] = jobs(brief);
  assert.equal(job.role, 'r1');
  assert.ok(job.aside, 'writing loads nothing');
  assert.match(r.task(job), /Write the 3D model DOM-1/);
  const [set] = await staged([{ ...model, stage: 'brief', isSet: true, role }]);
  assert.match(r.task(jobs(set)[0]), /Write the 3D asset set DOM-1/);
  const [one] = await staged([{ ...model, stage: 'parts', role, parts: [part(1, { assignee: model.assignee })] }]);
  assert.equal(jobs(one)[0].role, 'modeller', 'the lead has only split the work');
  const [check] = await staged([{ ...model, stage: 'model_check', role: { id: 'r2' } }]);
  assert.ok(jobs(check).every((j) => j.role === 'r2'));
});

test('models and briefs fan out over the fixed rubric with no shared conversation or partial verdict', async () => {
  const r = runner();
  const [item] = await staged([{ ...model, stage: 'model_check', agentModel: 'large' }]);
  const jobs = (v) => r.projectJobs(settings, ['codex'], 'Farm', [], [v]);
  assert.equal(jobs({ ...item, stage: 'modeling' })[0].apart, undefined);
  const list = jobs(item);
  assert.equal(list.length, 7);
  assert.equal(new Set(list.map((j) => j.id)).size, 7);
  assert.deepEqual(list.map((j) => j.vars.name), criteria.model.map((c) => c.name));
  const round = r.state.evaluations['DOM-1'];
  for (const job of list.toReversed()) {
    assert.ok(job.apart && job.runsOn === 'large');
    assert.ok(!evaluations.complete(round));
    assert.ok(!r.task(job).includes('private result'));
    assert.match(r.task(job), /domovoi model DOM-1/);
    evaluations.record(round, job, JSON.stringify({ score: job.index, reason: 'private result' }));
    assert.ok(!jobs(item).some((j) => j.id === job.id));
  }
  assert.ok(evaluations.complete(round));
  assert.deepEqual(round.scores.map((s) => s.score), [0, 1, 2, 3, 4, 5, 6]);
  const next = jobs({ ...item, updatedAt: '2026-02-01T00:00:00Z' });
  assert.deepEqual(next.map((j) => j.vars.name), list.map((j) => j.vars.name));
  assert.notEqual(next[0].apart, list[0].apart);
  evaluations.record(r.state.evaluations['DOM-1'], list[0], '{"score":10,"reason":"stale"}');
  assert.deepEqual(r.state.evaluations['DOM-1'].scores, []);
  const brief = jobs({ ...item, identifier: 'DOM-2', kind: 'video', stage: 'brief_review' });
  assert.equal(brief.length, 5);
  assert.ok(brief.every((j) => r.task(j).includes('domovoi video DOM-2')));
  const cut = jobs({ ...item, identifier: 'DOM-2', kind: 'video', stage: 'video_check' });
  assert.equal(cut.length, 5);
  assert.equal(r.state.evaluations['DOM-2'].kind, 'video_check');
  assert.ok(cut.every((j) => j.staged === 'video' && j.vars.command === 'video' && r.task(j).includes('cut.path')));
  assert.notEqual(cut[0].apart, brief[0].apart);
  assert.deepEqual(jobs({ ...item, asks: true }), []);
});

test('a project planner cannot pick duplicate criteria and an invalid score never counts', () => {
  const r = runner();
  const item = { ...model, evaluateProject: true, focused: true, state: { name: 'Codex' }, agent: 'codex' };
  const jobs = () => r.projectJobs(on(step('work', 'codex', 'Codex')), ['codex'], 'Farm', [item], []);
  const [plan] = jobs();
  const round = r.state.evaluations['DOM-1'];
  assert.equal(plan.template, 'evaluate-plan');
  assert.match(r.task(plan), /domovoi issue DOM-1/);
  const entry = { name: 'Save', check: 'Reload a save' };
  for (const list of [[], [entry, entry, entry], Array(9).fill(entry)]) {
    assert.throws(() => evaluations.record(round, plan, JSON.stringify(list)));
  }
  evaluations.record(round, plan, JSON.stringify([entry, { name: 'Harvest', check: 'Grow corn' }, { name: 'Shop', check: 'Sell corn' }]));
  const list = jobs();
  assert.equal(list.length, 3);
  assert.ok(!r.task(list[0]).includes('Sell corn'));
  for (const score of [null, -1, 11, 8.1, '10']) {
    assert.throws(() => evaluations.record(round, list[0], JSON.stringify({ score, reason: 'Test' })));
  }
  assert.throws(() => evaluations.record(round, list[0], 'no result'));
  assert.throws(() => evaluations.record(round, list[0], '{"score":9,"reason":""}'));
  assert.equal(jobs().length, 3);
});

test('a whole project is scored by the fixed criteria, which an older API does not have', () => {
  const r = runner();
  const item = { ...model, evaluateProject: true, focused: false, state: { name: 'Codex' }, agent: 'codex' };
  const jobs = () => r.projectJobs(on(step('work', 'codex', 'Codex')), ['codex'], 'Farm', [item], []);
  const list = jobs();
  assert.deepEqual(list.map((j) => j.vars.name), criteria.project.map((c) => c.name));
  assert.match(r.task(list[0]), /domovoi issue DOM-1/);
  r.state.evaluations = {};
  r.site = { criteria: { ...criteria, project: undefined } };
  assert.equal(jobs()[0].template, 'evaluate-plan');
});

test('a run folder that cannot be removed stops neither the start of the app nor the end of a run', (t) => {
  const { install, serve } = require('../src/commands');
  // As on Windows while a process left by an agent still holds the folder.
  t.mock.method(fs, 'rmSync', (file) => {
    throw Object.assign(new Error(`EPERM, Permission denied: '${file}'`), { code: 'EPERM' });
  });
  assert.ok(fs.existsSync(path.join(install(), 'domovoi')));
  assert.doesNotThrow(() => serve({}).stop());
});

test('the app starts with the command of the last start when it cannot be written again', (t) => {
  const { install } = require('../src/commands');
  const command = path.join(install(), 'domovoi');
  const before = fs.readFileSync(command, 'utf8');
  t.mock.method(fs, 'writeFileSync', (file) => {
    throw Object.assign(new Error(`EPERM, Permission denied: '${file}'`), { code: 'EPERM' });
  });
  assert.equal(path.join(install(), 'domovoi'), command);
  assert.equal(fs.readFileSync(command, 'utf8'), before);
});

test('research ends and frees its place when its folder cannot be removed', async (t) => {
  const refuse = () => {
    throw Object.assign(new Error('EPERM, Permission denied'), { code: 'EPERM' });
  };
  t.mock.method(fs, 'rmSync', refuse);
  t.mock.method(fs.promises, 'rm', async (dir) => {
    fs.rmdirSync(dir); // nothing is left behind by the test
    refuse();
  });
  const r = Object.assign(runner(), { tracker: async () => { throw new Error('the site is away'); }, soon() {} });
  await r.run(settings, '', { id: 'locked', stage: 'market', kind: 'analysis', agent: 'claude', title: 'Market' });
  assert.equal(r.running.size, 0);
});

test('Windows uses standalone Node outside app.asar when available and keeps Electron as a fallback', { skip: process.platform !== 'win32' }, () => {
  const { install } = require('../src/commands');
  const env = process.env;
  try {
    process.env = { ...env, ProgramFiles: '', PATH: path.dirname(process.execPath) };
    const bin = install();
    const launcher = () => fs.readFileSync(path.join(bin, 'domovoi.cmd'), 'utf8');
    assert.match(launcher(), /node\.exe" "%~dp0cli\.cjs"/i);
    assert.deepEqual(fs.readFileSync(path.join(bin, 'cli.cjs')), fs.readFileSync(require.resolve('../src/cli')));
    process.env.PATH = '.';
    install();
    assert.match(launcher(), /ELECTRON_RUN_AS_NODE=1/);
    assert.doesNotMatch(launcher(), /2>nul/);
  } finally {
    process.env = env;
  }
});

test('the video evaluator gets only the newest original file', async () => {
  const { runCommand } = require('../src/commands');
  const versions = [{ number: 3, language: 'ru' }, { number: 2 }, { number: 1 }].map((v) => ({ ...v, author: person }));
  const site = { evaluation: { command: 'video', id: 'DOM-1' }, ws: async (url) => url,
    request: async () => ({ comments: [], video: { ...model, stage: 'video_check', files: [], posts: [], versions } }) };
  const downloaded = [];
  const result = await runCommand(site, ['video', 'DOM-1'], undefined, [], async (file) => {
    downloaded.push(file.number);
    return '/tmp/cut.mp4';
  });
  assert.deepEqual(downloaded, [2]);
  assert.deepEqual(JSON.parse(result).cut, { number: 2, path: '/tmp/cut.mp4' });
});

test('an evaluator can only read its assignment, without earlier agent opinions', async () => {
  const { runCommand } = require('../src/commands');
  const evaluation = { command: 'build', id: 'DOM-1' };
  const site = { evaluation, ws: async (url) => url, request: async (_, url) => {
    if (url.endsWith('comments')) return { comments: [
      { author: { kind: 'app' }, body: '8/10' }, { author: { kind: 'user' }, body: 'Try mobile' },
    ] };
    if (url.endsWith('attachments')) return { attachments: [] };
    assert.equal(url, '/builds/DOM-1');
    return { build: { referenceIds: [], workers: [], reviewNotes: '8/10' } };
  } };
  for (const args of [['comment', 'DOM-1'], ['issue', 'DOM-1'], ['build', 'DOM-2']]) {
    await assert.rejects(runCommand(site, args, undefined, []), /only read/);
  }
  assert.ok(!evaluation.read);
  const shown = JSON.parse(await runCommand(site, ['build', 'DOM-1'], undefined, []));
  assert.equal(evaluation.read, true);
  assert.equal(shown.reviewNotes, undefined);
  assert.deepEqual(shown.comments.map((comment) => comment.body), ['Try mobile']);
});

test('the queue runs one fresh CLI per criterion within limits, resumes after restart and publishes once', async () => {
  const { once } = require('node:events');
  const store = require('../src/store');
  const { claude } = require('../src/agents');
  const original = { command: claude.command, local: store.loadSettings };
  const calls = [];
  const published = [];
  const conf = { ...on(step('work', 'claude', 'Claude')), projects: { Farm: { enabled: true, folder: dir } }, agents: { claude: {} },
    maxParallel: 3, limitPerProject: true, maxPerProject: 2, limitRunsPerDay: true, maxRunsPerDay: 2 };
  const site = { criteria, issues: async () => [], analysisQueue: async () => [], comments: async () => [],
    ws: async (url) => url, request: async (_, url) => url.endsWith('comments') ? { comments: [] }
      : { video: { ...model, stage: 'brief_review', files: [], versions: [], posts: [] } },
    staged: async (kind) => kind === 'video' && !published.length ? [{ ...model, kind, stage: 'brief_review', assignee: 'c' }] : [],
    evaluate: async (id, round) => published.push({ id, scores: round.scores }) };
  const start = () => Object.assign(runner(), { site, mine: { claude: 'c' }, ready: () => true, settings: () => conf,
    readWork: async () => {}, tracker: async () => ({ app: site }), follow() {}, soon() {} });
  try {
    store.loadSettings = () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' });
    claude.command = (options) => {
      calls.push(options);
      const event = { type: 'result', result: JSON.stringify({ score: 9, reason: 'Checked' }) };
      return { bin: process.execPath, args: ['-e', `
        require('node:child_process').execSync('domovoi video DOM-1', { windowsHide: true });
        console.log(JSON.stringify(${JSON.stringify(event)}));
      `] };
    };
    let r = start();
    const batch = async (size) => {
      await r.tick();
      assert.equal(r.running.size, size);
      if (size) await once(r, 'idle');
    };
    await batch(2);
    await batch(0);
    assert.equal(published.length, 0);
    r = Object.assign(start(), { state: JSON.parse(JSON.stringify(r.state)) });
    conf.maxRunsPerDay = 10;
    await batch(2);
    await batch(1);
    await batch(0);
    await batch(0);
    assert.equal(calls.length, 5);
    assert.equal(new Set(calls.map((c) => c.session)).size, 5);
    assert.ok(calls.every((c) => !c.resume && !c.toolsUrl && !c.prompt.includes('Checked')));
    assert.equal(published.length, 1);
    assert.deepEqual(published[0].scores.map((s) => s.name), criteria.video.map((c) => c.name));
  } finally {
    store.loadSettings = original.local;
    claude.command = original.command;
  }
});

test('animation jobs stop for each human decision and resume the assigned stage on a reply', async () => {
  const site = new DomovoiApp('http://site', 'key');
  site.slug = 'ws';
  const r = runner();
  for (const stage of ['finding', 'motion_references', 'animating', 'saving_animation']) {
    site.request = async (_, url) => {
      const stages = new URL(url, site.site).searchParams.getAll('stage');
      assert.ok(stages.includes(stage));
      assert.ok(!stages.some((name) => ['source_review', 'motion_review', 'animation_review'].includes(name)));
      return { models: [{ ...model, stage, isAnimation: true }] };
    };
    const list = (await site.staged('model', ['Farm'])).map((item) => ({ ...item, agent: 'codex' }));
    const [job] = r.projectJobs(settings, ['codex'], 'Farm', [], list);
    const prompt = r.task(job);
    assert.equal(job.template, `model-${stage}`);
    assert.match(prompt, /domovoi model-submit DOM-1/);
    assert.ok(!prompt.includes('{{'));
    r.state.pending[job.id] = { model: { stage, agent: job.agent } };
    const comment = { ...job, kind: 'comment', template: 'model-comment' };
    assert.ok(r.task(comment).includes(prompt));
    assert.ok(!r.task({ ...comment, agent: 'claude' }).includes(prompt));
    delete r.state.pending[job.id];
  }
});

test('animation handoff keeps the confirmed screenshot and discards work for an earlier source', async () => {
  const { runCommand } = require('../src/commands');
  const versions = [
    { stage: 'animating', body: 'attachment:clip' },
    { stage: 'motion_references', body: 'attachment:poses' },
    { stage: 'finding', body: 'attachment:shot' },
    { stage: 'finding', body: 'attachment:rejected' },
  ];
  const site = { ws: async (url) => url, request: async (_, url) => {
    if (url.endsWith('attachments')) return { attachments: ['clip', 'poses', 'shot', 'rejected', 'new'].map((id) => ({ id })) };
    if (url.endsWith('comments')) return { comments: [] };
    return { model: { ...model, isAnimation: true, versions, parts: [], workers: [], files: [] } };
  } };
  const read = async () => JSON.parse(await runCommand(site, ['model', 'DOM-1'], undefined, [], async (file) => file.id));
  const shown = await read();
  assert.deepEqual([shown.source, shown.references, shown.animation], ['attachment:shot', 'attachment:poses', 'attachment:clip']);
  assert.deepEqual(shown.files.map((file) => file.path), ['clip', 'poses', 'shot']);
  versions.unshift({ stage: 'finding', body: 'attachment:new' });
  const changed = await read();
  assert.deepEqual([changed.source, changed.references, changed.animation], ['attachment:new', null, null]);
  assert.deepEqual(changed.files.map((file) => file.path), ['new']);
  // Accepted references turned into an animation stay in sight whatever the round.
  assert.equal(changed.lookReferences, undefined);
  versions.push({ stage: 'references', body: 'attachment:rejected' });
  const turned = await read();
  assert.deepEqual([turned.references, turned.lookReferences], [null, 'attachment:rejected']);
  assert.deepEqual(turned.files.map((file) => file.path), ['rejected', 'new']);
});

test('builds use the project folder queue, a separate review session and focused prompts', async () => {
  const site = new DomovoiApp('http://site', 'key');
  site.slug = 'ws';
  const r = runner();
  for (const stage of ['analysis', 'references', 'planning', 'worker', 'building', 'review', 'demo']) {
    site.request = async (_, url) => {
      assert.match(url, /builds\?project=Farm/);
      const stages = new URL(url, site.site).searchParams.getAll('stage');
      assert.ok(stages.includes(stage));
      assert.ok(!stages.includes('analysis_review') && !stages.includes('references_review') && !stages.includes('assets'));
      return { builds: [{ ...model, stage, taskIndex: 0, project: { name: 'Farm', id: 'farm' } }] };
    };
    const list = (await site.staged('build', ['Farm'])).map((item) => ({ ...item, agent: 'codex' }));
    const jobs = r.projectJobs(settings, ['codex'], 'Farm', [], list);
    const [job] = jobs;
    assert.equal(job.url, 'http://site/w/ws/projects/farm');
    assert.equal(job.template, stage === 'review' ? 'evaluate' : `build-${stage}`);
    assert.equal(jobs.length, stage === 'review' ? 6 : 1);
    assert.match(r.task(job), /domovoi build DOM-1/);
    if (stage !== 'analysis') {
      assert.match(r.task(job), /reportFiles.*in full/);
      assert.match(r.task(job), /Do not repeat market research/);
    }
    if (stage === 'analysis') {
      assert.equal(job.apart, 'analysis');
      assert.match(r.task(job), /--action analysis/);
    }
    if (stage === 'worker') {
      const turn = (taskIndex) => r.projectJobs(settings, ['codex'], 'Farm', [], [{ ...list[0], stageAt: 'later', taskIndex }])[0];
      assert.equal(job.apart, turn(0).apart);
      assert.notEqual(job.apart, turn(1).apart);
    }
    assert.equal(r.task(job).includes('--action models'), ['worker', 'building'].includes(stage));
    assert.ok(!r.task(job).includes('{{'));
  }
  for (const stage of ['references', 'modeling']) {
    const [job] = r.projectJobs(settings, ['codex'], 'Farm', [], await staged([{ ...model, stage, automatic: true }]));
    assert.equal(job.template, `asset-${stage}`);
    assert.match(r.task(job), /domovoi model-submit DOM-1/);
  }
});

test('game builds carry the requested game through separate assignments, review and resumed work', () => {
  const r = runner();
  const jobs = (stage, taskIndex = 0) => r.projectJobs(settings, ['codex'], 'Farm', [], [
    { ...model, kind: 'build', agent: 'codex', stage, taskIndex },
  ]);
  for (const stage of ['planning', 'worker', 'building', 'review']) {
    const [job] = jobs(stage);
    const prompt = r.task(job, 'game');
    assert.match(prompt, /scope/);
    assert.doesNotMatch(prompt, /3–5 hours|180–300 minutes/);
    assert.match(prompt, /GAME_PLAN.md/);
    assert.match(prompt, /Never turn a multiplayer game into a single-player one/);
    assert.match(prompt, /Only the owner can agree to a replacement/);
    assert.match(prompt, /not a prototype/);
    assert.ok(!prompt.includes('{{'));
    for (const type of ['app', 'site', 'other', undefined]) {
      const other = r.task(job, type);
      assert.match(other, /scope/);
      assert.doesNotMatch(other, /3–5 hours|GAME_PLAN.md/);
    }
  }
  for (const stage of ['analysis', 'references', 'demo']) {
    for (const type of ['game', 'app', 'site', 'other']) assert.match(r.task(jobs(stage)[0], type), /scope/);
  }
  assert.match(r.task(jobs('planning')[0], 'game'), /use all maxWorkers assignments/);
  assert.match(r.task(jobs('planning')[0]), /unmet needs.*acceptance checks/);
  assert.match(r.task(jobs('worker')[0]), /pain point/);
  assert.match(r.task(jobs('building')[0]), /selected niche/);
  assert.equal(new Set(Array.from({ length: 6 }, (_, i) => jobs('worker', i)[0].apart)).size, 6);
  assert.match(r.task(jobs('building')[0], 'game'), /Withhold --action built/);
  assert.match(r.task(jobs('review')[0], 'game'), /at most 8/);
  // Evaluators may not comment: only those who build are told to ask about a requirement they cannot meet.
  for (const stage of ['planning', 'worker', 'building']) assert.match(r.task(jobs(stage)[0]), /ask on the issue with `--question`/);
  assert.doesNotMatch(r.task(jobs('review')[0], 'game'), /--question/);
  assert.doesNotMatch(r.task(jobs('demo')[0], 'game'), /--action built/);

  r.state.pending['DOM-1'] = { project: 'Farm', build: { stage: 'building', agent: 'codex' },
    comments: [{ agent: 'codex', thread: 'thread', body: 'Continue' }] };
  const [reply] = jobs('building');
  assert.match(r.task(reply, 'game'), /scope/);
  assert.match(r.task(reply, 'game'), /--action built/);
});

test('project commands deliver the brief, user decision and current pictures separately', async () => {
  const { runCommand } = require('../src/commands');
  const build = { revision: 5, stage: 'planning', scope: 'Two screens and local history.', description: 'See attachment:photo and attachment:video',
    market: [{ kind: 'decision', text: 'Cool tones.' }], referenceIds: ['new'], feedback: 'See attachment:correction', workers: ['c'], maxWorkers: 2 };
  const site = { ws: async (url) => url, request: async (method, url, body) => {
    if (method === 'POST') assert.deepEqual(body, { revision: 5, action: 'plan', tasks: [{ worker: 1, task: 'Farm' }] });
    if (url.endsWith('attachments')) return { attachments: [{ id: 'old' }, { id: 'new' }, { id: 'correction' }, { id: 'photo' }, { id: 'video' }] };
    if (url.endsWith('comments')) return { comments: [] };
    if (!url) return { members: [person] };
    assert.equal(url, '/builds/DOM-1');
    return { build };
  } };
  const shown = JSON.parse(await runCommand(site, ['build', 'DOM-1'], undefined, [], async (file) => file.id));
  assert.deepEqual(shown.briefFiles, [{ attachment: 'photo', path: 'photo' }, { attachment: 'video', path: 'video' }]);
  assert.deepEqual(shown.market, build.market);
  assert.equal(shown.scope, build.scope);
  assert.equal(shown.reportFiles, undefined);
  assert.deepEqual(shown.references, ['new']);
  assert.deepEqual(shown.workers, ['Claude']);
  assert.deepEqual(shown.noteFiles, [{ attachment: 'correction', path: 'correction' }]);
  await runCommand(site, ['build-step', 'DOM-1', '--action', 'plan', '--revision', '5'], '[{"worker":1,"task":"Farm"}]', []);
  await assert.rejects(runCommand(site, ['build-step', 'DOM-1', '--action', 'built'], undefined, []), /revision/);
});

test('build reports keep every section in local files even when command output would be truncated', async () => {
  const { keeper, runCommand } = require('../src/commands');
  const market = { id: 'original', brief: { topic: 'Sandbox games' }, sections: {
    preferences: { reviews: Array.from({ length: 60 }, (_, i) => ({ product: 'Island ' + i, detail: 'я'.repeat(1200) })) },
    opportunities: { directions: [{ title: 'A' }, { title: 'Island' }] },
  } };
  const idea = { id: 'new', brief: { source: { marketId: 'original', niche: 1 } },
    sections: { naming: { domains: ['island.game'] }, strategy: { firstStep: 'Test the co-op' } } };
  const build = { analysisId: 'new', reports: { idea, market }, description: 'Edited', referenceIds: [], workers: [] };
  const app = { ws: async url => url, request: async (_, url) => {
    if (url.endsWith('attachments')) return { attachments: [] };
    if (url.endsWith('comments')) return { comments: [] };
    assert.equal(url, '/builds/DOM-1');
    return { build };
  } };
  const read = async keep => JSON.parse(await runCommand(app, ['build', 'DOM-1'], undefined, [], keep));
  const keep = keeper(dir);
  const shown = await read(keep);
  assert.equal(shown.reports, undefined);
  assert.ok(JSON.stringify(shown).length < 2000);
  for (const kind of ['idea', 'market']) {
    assert.deepEqual(JSON.parse(fs.readFileSync(shown.reportFiles[kind], 'utf8')), build.reports[kind]);
  }
  assert.deepEqual((await read(keep)).reportFiles, shown.reportFiles);
  assert.notEqual((await read(keeper(dir))).reportFiles.idea, shown.reportFiles.idea);
  build.reports.market = null;
  assert.deepEqual((await read(keep)).reportFiles, { idea: shown.reportFiles.idea });
});

test('an enabled project enters the queue with or without a folder here', async () => {
  const store = require('../src/store');
  const work = require('../src/work');
  const local = store.loadSettings;
  const r = runner();
  const projects = ['Farm', 'No folder', 'Off', 'Deciding'].map((name, i) => ({ id: name, name, build: { stage: i === 3 ? 'references_review' : 'references' } }));
  const site = {
    analysisQueue: async () => [], comments: async () => [],
    issues: async () => [],
    async staged(kind, names) {
      if (kind !== 'build') return [];
      return names.map((name) => ({ ...model, identifier: name, project: { name }, kind, stage: 'references', assignee: 'x' }));
    },
  };
  const enabled = ['Farm', 'No folder', 'Deciding'];
  const settings = work.resolve({ projects: enabled, agents: [], path: [] }, { projects, statuses: [] }, {});
  const folders = { Farm: '/farm', Off: '/off', Deciding: '/deciding' };
  try {
    store.loadSettings = () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' });
    Object.assign(r, { site, mine: { codex: 'x' }, readWork: async () => {}, follow: () => {}, ready: () => true,
      settings: () => ({ ...settings, paused: true, agents: { codex: {} },
        projects: Object.fromEntries(projects.map(({ name }) => [name, { ...settings.projects[name], folder: folders[name] }])) }) });
    await r.tick();
    assert.deepEqual(r.queue.map((job) => job.project), ['Farm', 'No folder']);
  } finally {
    store.loadSettings = local;
  }
});

test('agents do not start creating a project until it has a folder', async (t) => {
  const store = require('../src/store');
  const { codex } = require('../src/agents');
  const local = { site: 'http://site', account: { workspace: { slug: 'ws' } } };
  t.mock.method(store, 'loadSettings', () => local);
  const started = [];
  t.mock.method(codex, 'command', ({ folder }) => {
    started.push(folder);
    return { bin: process.execPath, args: ['-e', ''] };
  });
  const item = (identifier, kind, stage, extra) => ({ ...model, identifier, kind, stage, assignee: 'x', ...extra });
  const site = {
    analysisQueue: async () => [], comments: async () => [], issues: async () => [],
    staged: async (kind) => ({ build: [item('DOM-1', kind, 'references')], model: [item('DOM-2', kind, 'modeling', { automatic: true }), item('DOM-3', kind, 'modeling')] }[kind] ?? []),
  };
  const p = { id: 'farm', enabled: true, folder: '', build: 'references' };
  const s = { ...settings, agents: { codex: {} }, projects: { Farm: p }, maxParallel: 3, paused: true };
  const app = { dropQuestion: async () => {}, stageOf: async () => ({}) };
  const r = Object.assign(runner(), { site, mine: { codex: 'x' }, settings: () => s, ready: () => true, readWork: async () => {}, follow() {}, sendRuns() {}, soon() {}, tracker: async () => ({ app }) });
  r.state.site = store.home(local);
  const waits = () => r.queue.map((j) => [j.id, j.noFolder]);
  await r.tick();
  // The models it orders are saved there as well; other work of the project may go on at home.
  assert.deepEqual(waits(), [['DOM-1', true], ['DOM-2', true], ['DOM-3', false]]);
  const [build] = r.queue;
  await r.run(s, 'Farm', build); // by hand
  assert.deepEqual(started, []);
  assert.equal(r.state.runs, 0);
  const run = t.mock.method(r, 'run', () => {});
  s.paused = false;
  await r.tick();
  assert.deepEqual(run.mock.calls.map((c) => c.arguments[2].id), ['DOM-3']);
  run.mock.restore();
  s.paused = true;
  p.folder = dir;
  await r.tick();
  assert.deepEqual(waits(), [['DOM-1', false], ['DOM-2', false], ['DOM-3', false]]);
  await r.run(s, 'Farm', r.queue[0]);
  assert.deepEqual(started, [dir]);
});

test('a project without a folder starts at home, and never resumes into another folder', async (t) => {
  const { claude } = require('../src/agents');
  const calls = [];
  t.mock.method(claude, 'command', (options) => {
    calls.push(options);
    const check = 'const ok = process.cwd() === require("fs").realpathSync(process.argv[1]); console.log(JSON.stringify({ type: "result", is_error: !ok }))';
    return { bin: process.execPath, args: ['-e', check, options.folder] };
  });
  const app = { assign: async () => {}, dropQuestion: async () => {} };
  const r = Object.assign(runner(), { tracker: async () => ({ app }), soon() {} });
  const p = { id: 'farm', enabled: true, folder: '' };
  const s = { ...on(step('work', 'claude', 'Todo')), projects: { Farm: p } };
  const [job] = r.projectJobs(s, ['claude'], 'Farm', [{ ...model, state: { name: 'Todo' } }], []);
  const run = () => r.run(s, 'Farm', job);
  await run();
  assert.equal(calls[0].folder, os.homedir());
  assert.match(calls[0].prompt, /requested task on this computer/);
  assert.doesNotMatch(calls[0].prompt, /merge into main/);
  await run();
  assert.ok(calls[1].resume);
  p.folder = dir;
  await run();
  assert.equal(calls[2].folder, dir);
  assert.ok(!calls[2].resume);
  assert.deepEqual(r.state.failed, {});
});

test('a long Codex startup error shows the Windows sandbox cause in the run log', async (t) => {
  const cause = 'windows unelevated restricted-token sandbox cannot enforce split filesystem read restrictions directly';
  const error = "Error: thread/start: thread/start failed: error creating thread: failed to load AGENTS.md instructions for environment `local`: failed to prepare fs sandbox: failed to prepare Windows sandbox: " + cause;
  const { codex } = require('../src/agents');
  t.mock.method(codex, 'command', () => ({ bin: process.execPath, args: ['-e', 'console.error(process.argv[1]); process.exitCode = 1', error] }));
  const app = { assign: async () => {}, dropQuestion: async () => {} };
  const r = Object.assign(runner(), { tracker: async () => ({ app }), soon() {} });
  const s = { ...on(step('work', 'codex', 'Todo')), projects: { Farm: { id: 'farm', enabled: true, folder: dir } } };
  const [job] = r.projectJobs(s, ['codex'], 'Farm', [{ ...model, state: { name: 'Todo' } }], []);
  await r.run(s, 'Farm', job);
  assert.ok(Object.values(r.state.failed).some((line) => line.includes(cause)));
});

test('after the second failure the comment can be retried from the site, whose reply starts the agent again', async (t) => {
  const { codex } = require('../src/agents');
  t.mock.method(codex, 'command', () => ({ bin: process.execPath, args: ['-e', 'console.error("no space left"); process.exitCode = 1'] }));
  const bodies = [];
  const app = new DomovoiApp('http://site', 'key');
  app.slug = 'ws';
  app.request = async (method, url, body) => {
    if (method === 'POST' && url.endsWith('/comments')) bodies.push(body);
    return { comment: { id: 'stop' }, issue: { updatedAt: '2026-01-01T11:00:00Z' } };
  };
  const r = Object.assign(runner(), { tracker: async () => ({ app }), soon() {} });
  const s = { ...on(step('work', 'codex', 'Todo')), projects: { Farm: { id: 'farm', enabled: true, folder: dir } } };
  const issue = { ...model, identifier: 'DOM-77', state: { name: 'Todo' } };
  const jobs = (updatedAt) => r.projectJobs(s, ['codex'], 'Farm', [{ ...issue, updatedAt }], []);
  await r.run(s, 'Farm', jobs(model.updatedAt)[0]);
  assert.equal(bodies.length, 0);
  await r.run(s, 'Farm', jobs(model.updatedAt)[0]);
  assert.equal(bodies.length, 1);
  assert.deepEqual([bodies[0].question, bodies[0].retry], [true, true]);
  assert.match(bodies[0].body, /twice in a row/);
  assert.deepEqual(jobs('2026-01-01T11:00:00Z'), []);

  const reply = { id: 'again', body: 'Try again.', user: {}, mentions: [], parent: { id: 'stop', user: { id: 'x' } }, issue, createdAt: '2026-01-01T12:00:00Z' };
  await r.collectComments(s, { comments: async () => [reply] }, ['Farm'], new Map([['x', 'codex']]));
  assert.deepEqual(jobs('2026-01-01T12:00:00Z').map((j) => [j.kind, j.id]), [['comment', 'DOM-77']]);
});

test('turning a project off stops even a run still preparing to spawn', async (t) => {
  const store = require('../src/store');
  const local = { site: 'http://site', account: { workspace: { slug: 'ws' } } };
  t.mock.method(store, 'loadSettings', () => local);
  const p = { id: 'farm', enabled: true, folder: '' };
  const s = { ...on(step('work', 'claude', 'Todo')), projects: { Farm: p } };
  const r = Object.assign(runner(), { settings: () => s, readWork: async () => {}, follow() {}, sendRuns() {}, soon() {} });
  r.state.site = store.home(local);
  const [job] = r.projectJobs(s, ['claude'], 'Farm', [{ ...model, state: { name: 'Todo' } }], []);
  const app = { assign: async () => {}, dropQuestion: async () => {} };
  const { promise, resolve } = Promise.withResolvers();
  r.tracker = () => promise;
  const command = t.mock.method(require('../src/agents').claude, 'command', () => { throw new Error('unexpected launch'); });
  const running = r.run(s, 'Farm', job);
  p.enabled = false;
  await r.tick();
  resolve({ app });
  await running;
  assert.equal(command.mock.callCount(), 0);
  assert.equal(r.state.retry[job.id], undefined);
});

test('every run in a project is told the stack its owner chose, and only what fits its type', () => {
  assert.equal(work.stackText('Farm', undefined), '');
  assert.equal(work.stackText('Farm', { type: null, engine: null, framework: null, languages: [], platforms: [] }), '');
  const game = work.stackText('Farm', { type: 'game', engine: 'godot', framework: 'react', languages: ['gdscript'], platforms: ['steam', 'itch'] });
  assert.match(game, /^The owner chose what the Farm project is made with: type game; engine godot; languages gdscript; platforms steam, itch\. /);
  assert.ok(!game.includes('react'));
  assert.match(work.stackText('Site', { type: 'site', engine: 'godot', framework: 'astro', languages: [], platforms: ['steam'] }), /: type site; framework astro\. /);
});

test('runs go to the site once, each with its agent key, the history of older versions too', async () => {
  const store = require('../src/store');
  const readRuns = store.readRuns;
  const home = 'http://site/w/ws';
  const at = (minute) => Date.UTC(2026, 0, 1, 0, minute);
  const run = (extra) => ({ issue: 'DOM-1', title: 'Pig', project: 'Farm', agent: 'codex', kind: 'work', started: at(0), ended: at(1), ok: true, tokens: 10, ...extra });
  const lines = [
    run({}), // an older version kept no workspace: it is the one signed in to now
    run({ site: 'http://site/w/other' }),
    run({ agent: 'claude', site: home, project: 'Gone', projectId: 'p2', ok: false, tokens: undefined, model: 'claude-opus-5-5', effort: 'high' }),
    run({ agent: 'removed', site: home }),
    run({ kind: 'linear', site: home }),
  ];
  const sent = {};
  let down = true;
  const r = Object.assign(runner(), {
    mine: { codex: 'x', claude: 'c' },
    state: { ...store.freshState(), site: home },
    settings: () => ({ projects: { Farm: { id: 'p1' } } }),
    tracker: async (_, id) => ({
      app: {
        async runs(list) {
          if (down) throw new Error('offline');
          sent[id] = [...(sent[id] ?? []), ...list];
        },
      },
    }),
  });
  try {
    store.readRuns = () => lines;
    await r.sendRuns();
    assert.equal(r.state.sentRuns, 0); // the next check tries again
    down = false;
    await r.sendRuns();
    const sentRun = (project, extra) => ({ issue: 'DOM-1', kind: 'work', project, startedAt: '2026-01-01T00:00:00.000Z', endedAt: '2026-01-01T00:01:00.000Z', ok: true, tokens: 10, model: null, effort: null, ...extra });
    assert.deepEqual(sent, { codex: [sentRun('p1')], claude: [sentRun('p2', { ok: false, tokens: 0, model: 'claude-opus-5-5', effort: 'high' })] });
    assert.equal(r.state.sentRuns, lines.length);
    await r.sendRuns();
    assert.equal(sent.codex.length, 1);
  } finally {
    store.readRuns = readRuns;
  }
});

test('a run keeps its last comment and its commits for the issue, and they go to the site in parts it takes', async (t) => {
  const { execFileSync } = require('node:child_process');
  const { claude } = require('../src/agents');
  const store = require('../src/store');
  const folder = path.join(dir, 'outcome');
  fs.mkdirSync(folder);
  const git = ['-c', 'user.name=A', '-c', 'user.email=a@example.com'];
  execFileSync('git', ['init', '-q'], { cwd: folder });
  let left;
  t.mock.method(claude, 'command', () => ({
    bin: process.execPath,
    args: ['-e', `require('child_process').execFileSync('git', ${JSON.stringify([...git, 'commit', '-q', '--allow-empty', '-m', 'Add a pig'])}); console.log(JSON.stringify({ type: 'result', is_error: false }))`],
  }));
  const { runCommand } = require('../src/commands');
  const posted = [];
  const app = {
    assign: async () => {}, dropQuestion: async () => {}, ws: async (url) => url,
    request: async (_, url) => ({ comment: { id: `c${posted.push(url)}`, author: {}, body: '' } }),
  };
  // Stands for the agent's `domovoi comment`: one on its issue, then one on another.
  t.mock.method(require('../src/commands'), 'serve', (runApp) => {
    const runDir = path.join(dir, 'outcome-run');
    left = (async () => {
      await runCommand(runApp, ['comment', 'dom-1', '--text', 'Done'], undefined, []);
      await runCommand(runApp, ['comment', 'DOM-2', '--text', 'See DOM-1'], undefined, []);
    })();
    return { dir: runDir, stop: () => fs.rmSync(runDir, { recursive: true }) };
  });
  const r = Object.assign(runner(), { tracker: async () => ({ app }), soon() {} });
  const s = { ...on(step('work', 'claude', 'Todo')), projects: { Farm: { id: 'farm', enabled: true, folder } } };
  const [job] = r.projectJobs(s, ['claude'], 'Farm', [{ ...model, state: { name: 'Todo' } }], []);
  const ended = once(r, 'run');
  await r.run(s, 'Farm', job);
  await left;
  const [record] = await ended;
  assert.equal(record.ok, true);
  assert.equal(record.commentId, 'c1');
  assert.deepEqual(record.commits.map((c) => [c.repo, c.subject, c.files]), [['outcome', 'Add a pig', []]]);

  const long = { ...record, site: 'http://site/w/ws', commits: [{ subject: 'x'.repeat(90_000) }] };
  t.mock.method(store, 'readRuns', () => [long, long, long]);
  const batches = [];
  Object.assign(r, { mine: { claude: 'c' }, settings: () => s, tracker: async () => ({ app: { runs: async (list) => batches.push(list) } }), cleanAnalyses() {} });
  Object.assign(r.state, { site: 'http://site/w/ws', sentRuns: 0 });
  await r.sendRuns();
  assert.deepEqual(batches.map((list) => list.length), [2, 1]);
  assert.deepEqual([batches[0][0].commentId, batches[0][0].commits], ['c1', long.commits]);
});

test('a project follows its own path, the others the common one', () => {
  const workspace = {
    statuses: ['Backlog', 'Todo', 'Claude', 'In Progress', 'In Review', 'Done'].map((name) => ({ id: name.toLowerCase(), name })),
    projects: [{ id: 'farm', name: 'Farm' }, { id: 'shop', name: 'Shop' }],
  };
  const common = [
    { kind: 'groom', statusId: 'backlog', agentId: 'x', memberIds: [], progressId: null, toId: 'todo' },
    { kind: 'work', statusId: 'claude', agentId: 'c', memberIds: [], progressId: null, toId: 'in review' },
    { kind: 'council', statusId: 'todo', agentId: 'other', memberIds: ['c', 'other'], progressId: null, toId: 'claude' },
  ];
  const own = [{ kind: 'work', statusId: 'todo', agentId: 'c', memberIds: [], progressId: 'in progress', toId: 'in review' }];
  const s = work.resolve({ agents: [{ id: 'c', enabled: true, model: '', effort: '', mode: '' }], projects: ['farm', 'shop'], path: common,
    projectPaths: { farm: own } }, workspace, { claude: 'c', codex: 'x' });
  assert.deepEqual(s.paths.Shop, s.path);
  assert.deepEqual(s.path[2], { kind: 'council', from: 'Todo', agent: '', members: ['claude'], progress: '', progressId: null, to: 'Claude' });
  assert.equal(s.agents.claude.workStatus, 'Claude');
  assert.equal(s.afterTesting, 'In Review');

  const r = runner();
  const issue = (identifier, name, project) => ({ ...model, identifier, state: { name }, project: { name: project } });
  const jobs = (project, ...list) => r.projectJobs(s, ['claude', 'codex'], project, list, []).map((j) => [j.kind, j.agent, j.id, j.from, j.progressId]);
  assert.deepEqual(jobs('Farm', issue('DOM-1', 'Todo', 'Farm'), issue('DOM-2', 'Claude', 'Farm'), issue('DOM-3', 'Backlog', 'Farm')),
    [['work', 'claude', 'DOM-1', 'Todo', 'in progress']]);
  // Shop: Codex grooms the backlog, Claude speaks in the council of another computer's agent, then works from its own status.
  assert.deepEqual(jobs('Shop', issue('DOM-4', 'Todo', 'Shop'), issue('DOM-5', 'Claude', 'Shop'), issue('DOM-6', 'Backlog', 'Shop')), [
    ['council', 'claude', 'DOM-4', 'Todo', undefined],
    ['work', 'claude', 'DOM-5', 'Claude', undefined],
    ['groom', 'codex', 'DOM-6', 'Backlog', undefined],
  ]);
  const [farm] = r.projectJobs(s, ['claude'], 'Farm', [issue('DOM-1', 'Todo', 'Farm')], []);
  assert.match(r.task(farm), /from the Todo status of the Farm project.*Domovoi has moved it to In Progress as you start\. Once it is tested and merged, move it to In Review/s);
  const [groom] = r.projectJobs(s, ['codex'], 'Shop', [issue('DOM-6', 'Backlog', 'Shop')], []);
  assert.match(r.task(groom), /is in Backlog of the Shop project.*move the issue to Todo/s);
});

test('whoever an issue is for does it: the first of its performers that is here and has some of its limit left', async (t) => {
  const r = Object.assign(runner(), { mine: { claude: 'c', codex: 'x' } });
  const s = on(step('groom', 'claude', 'Backlog', 'Todo', { who: 'lead' }), step('work', 'claude', 'Todo', 'In Review', { who: 'performer' }), step('review', 'codex', 'In Review', 'Done', { who: 'checker' }));
  const issue = (identifier, performers, state = 'Todo') => ({ ...model, identifier, performers, kind: 'task', state: { name: state } });
  const artist = [{ id: 'x', model: 'gpt-a', roleId: 'r1' }, { id: 'c', model: '', roleId: 'r1' }];
  const issues = [issue('DOM-1', [{ id: 'c', model: '', roleId: 'l' }]), issue('DOM-2', artist), issue('DOM-3', []), issue('DOM-4', [{ id: 'gemini', model: '', roleId: 'r2' }]), issue('DOM-5', [], 'Backlog')];
  const jobs = (agents = ['claude', 'codex']) => r.projectJobs(s, agents, 'Farm', issues, []).map((j) => [j.kind, j.id, j.agent, j.runsOn, j.role]);
  assert.deepEqual(jobs(), [['work', 'DOM-1', 'claude', undefined, 'l'], ['work', 'DOM-2', 'codex', 'gpt-a', 'r1'], ['groom', 'DOM-5', 'claude', undefined, 'lead']],
    'one for a person or for an agent of another computer is left alone');
  r.state.limits.codex = { until: Date.now() + 60_000, known: true };
  assert.deepEqual(jobs()[1], ['work', 'DOM-2', 'claude', undefined, 'r1'], 'the other one of the role goes on');
  assert.deepEqual(jobs(['codex'])[0], ['work', 'DOM-2', 'codex', 'gpt-a', 'r1'], 'or it waits');
  const [first] = r.projectJobs({ ...s, projects: {} }, ['codex'], 'Farm', [issue('DOM-6', [], 'In Review')], []);
  assert.deepEqual([first.kind, first.role], ['evaluation', 'checker']);

  // The run is told its role, the checker only that; a model of the role goes before the agent's own.
  const seen = [];
  t.mock.method(require('../src/agents').codex, 'command', ({ prompt, model }) => (seen.push([prompt, model]), { bin: process.execPath, args: ['-e', ''] }));
  const asked = [];
  const app = { rules: async (project, role) => (asked.push(role), 'Never push.'), craft: async (_, role) => `# Your role: ${role}`, assign: async () => {}, dropQuestion: async () => {} };
  Object.assign(r, { withRules: Runner.prototype.withRules, tracker: async () => ({ app }), soon() {} });
  const conf = { ...s, projects: { Farm: { id: 'farm', enabled: true, folder: dir } } };
  const [work] = r.projectJobs(conf, ['codex'], 'Farm', issues, []);
  await r.run(conf, 'Farm', work);
  await r.run(conf, 'Farm', first);
  assert.deepEqual(asked, ['r1']);
  assert.equal(seen[0][1], 'gpt-a');
  assert.match(seen[1][0], /^# Your role: checker\n\n# Your task\n\n/);
});

test('an issue whose write-up says how heavy it is goes to work without a check', async () => {
  const store = require('../src/store');
  const { claude, codex } = require('../src/agents');
  const original = { claude: claude.command, codex: codex.command, local: store.loadSettings };
  const statuses = [{ id: 's0', name: 'Backlog' }, { id: 's1', name: 'Todo' }];
  const issue = { identifier: 'DOM-1', light: null, title: 'Pig', updatedAt: '2026-01-01T10:00:00Z', state: statuses[0], project: { name: 'Farm' } };
  const shown = () => ({ ...issue, priority: 0, status: issue.state, labels: [], dueDate: null });
  const site = {
    criteria, analysisQueue: async () => [], comments: async () => [], staged: async () => [], dropQuestion: async () => {}, assign: async () => {},
    issues: async () => [{ ...issue }], issue: async () => shown(), ws: async (url) => url,
    request: async (method, url, body) => {
      if (method === 'PATCH') Object.assign(issue, { light: body.light, state: statuses.find((x) => x.id === body.statusId) });
      return url ? { issue: shown() } : { viewer: {}, statuses, projects: [], members: [], labels: [] };
    },
  };
  const conf = { ...on(step('groom', 'codex', 'Backlog', 'Todo'), step('work', 'claude', 'Todo')),
    projects: { Farm: { id: 'p1', enabled: true, folder: dir } }, agents: { claude: {}, codex: {} }, maxParallel: 1 };
  const r = Object.assign(runner(), { site, mine: { claude: 'c', codex: 'x' }, ready: () => true, settings: () => conf,
    readWork: async () => {}, tracker: async () => ({ app: site, viewerId: 'c' }), follow() {}, soon() {} });
  const runs = [];
  const lines = [];
  r.on('line', ({ line }) => lines.push(line));
  try {
    store.loadSettings = () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' });
    claude.command = codex.command = ({ prompt }) => {
      const live = r.running.get('DOM-1');
      runs.push([live.kind, live.agent, live.light]);
      if (live.kind === 'work') return { bin: process.execPath, args: ['-e', ''] };
      const [command] = prompt.match(/domovoi update DOM-1 --light yes --status "Todo"/);
      return { bin: process.execPath, args: ['-e', `require('node:child_process').execSync(${JSON.stringify(command)}, { windowsHide: true })`] };
    };
    for (let i = 0; i < 2; i++) {
      await r.tick();
      assert.equal(r.running.size, 1, lines.join('\n'));
      await once(r, 'idle');
    }
    assert.deepEqual([issue.light, issue.state.name], [true, 'Todo'], lines.join('\n'));
    assert.deepEqual(runs, [['groom', 'codex', false], ['work', 'claude', true]]);
  } finally {
    Object.assign(claude, { command: original.claude });
    Object.assign(codex, { command: original.codex });
    store.loadSettings = original.local;
  }
});

test('every run that says how heavy an issue is goes by the same rule', () => {
  const r = runner();
  const vars = { id: 'DOM-1', to: 'Todo' };
  for (const kind of ['check', 'groom', 'comment']) assert.match(r.task({ kind, template: kind, vars }), /The issue is light when .* not sure about\./, kind);
});

test('an issue of a project with the main branch on the server moves on only once its commits are there', async (t) => {
  const { execFileSync } = require('node:child_process');
  const { claude } = require('../src/agents');
  const { runCommand } = require('../src/commands');
  const root = path.join(dir, 'to-main');
  const [server, folder] = ['server', 'farm'].map((x) => path.join(root, x));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=A', '-c', 'user.email=a@example.com', ...args], { cwd: folder, env, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  const env = { ...process.env, GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z', GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z' }; // the owner's commits are older than the run's
  fs.mkdirSync(folder, { recursive: true });
  git('init', '-q', '--bare', '-b', 'main', server);
  git('init', '-q', '-b', 'main');
  git('remote', 'add', 'origin', server);
  git('commit', '-q', '--allow-empty', '-m', 'Start');
  git('push', '-q', 'origin', 'main');

  const statuses = [{ id: 'p', name: 'In Progress', type: 'started' }, { id: 'r', name: 'In Review', type: 'started' }, { id: 'd', name: 'Done', type: 'completed' }];
  const moved = [];
  const app = {
    assign: async () => {}, dropQuestion: async () => {}, ws: async (url) => url,
    request: async (method, url, body) => {
      if (method === 'PATCH') moved.push(body.statusId);
      return url === '' ? { statuses, projects: [], members: [] } : { issue: { identifier: 'DOM-1', description: '', status: statuses[0], labels: [], subIssues: [] } };
    },
  };
  // Stands for the agent: what it does in the folder, then its `domovoi update` commands.
  let act;
  let runApp;
  const prompts = [];
  t.mock.method(require('../src/commands'), 'serve', (given) => {
    runApp = given;
    return { dir: path.join(root, 'run'), stop: () => fs.rmSync(path.join(root, 'run'), { recursive: true, force: true }) };
  });
  t.mock.method(claude, 'command', ({ prompt }) => {
    prompts.push(prompt);
    return { bin: process.execPath, args: ['-e', act] };
  });
  const agent = (lines) => `const git = (...a) => require('child_process').execFileSync('git', ['-c', 'user.name=A', '-c', 'user.email=a@example.com', ...a]); ${lines}; console.log(JSON.stringify({ type: 'result', is_error: false })); setTimeout(() => {}, 60000)`;
  const update = (status) => runCommand(runApp, ['update', 'DOM-1', '--status', status], undefined, []);
  const r = Object.assign(runner(), { tracker: async () => ({ app, viewerId: 'c' }), soon() {} });
  const p = { id: 'farm', enabled: true, folder, pushMain: true };
  const s = { ...on(step('work', 'claude', 'Todo')), projects: { Farm: p } };
  const run = async (lines, during) => {
    act = agent(lines);
    const [job] = r.projectJobs(s, ['claude'], 'Farm', [{ ...model, state: { name: 'Todo' } }], []);
    const running = r.run(s, 'Farm', job);
    const live = r.running.get('DOM-1');
    while (!live.child || live.child.stdout.bytesRead === 0) await new Promise((resolve) => setTimeout(resolve, 20));
    await during();
    live.child.kill();
    await running;
  };

  await run(`require('fs').writeFileSync('pig.txt', 'pig'); git('checkout', '-q', '-b', 'fix'); git('add', '-A'); git('commit', '-q', '-m', 'Add a pig')`, async () => {
    await update('In Progress');
    await assert.rejects(update('In Review'), /not in origin\/main on the server yet/);
    await assert.rejects(update('Done'), /stays where it is/);
  });
  assert.match(prompts[0], /`origin\/main`, the one on the server[^]*it is at \w+ Start\.[^]*moves the issue on to In Review/);
  assert.deepEqual(moved, ['p']);
  assert.deepEqual(r.state.unlanded['DOM-1'], [git('rev-parse', 'fix')], 'the next run answers for it too');

  await run('0', async () => {
    await assert.rejects(update('In Review'), /stays where it is/);
    git('push', '-q', 'origin', 'fix:main');
    await update('In Review');
  });
  assert.deepEqual(moved, ['p', 'r']);
  assert.deepEqual(r.state.unlanded, {});

  p.pushMain = false;
  await run(`git('commit', '-q', '--allow-empty', '-m', 'Only here')`, () => update('Done'));
  assert.deepEqual(moved, ['p', 'r', 'd']);
  assert.doesNotMatch(prompts[2], /on the server/);
});

test('an accepted 3D model is handed on only once its commits are in the main branch on the server', async (t) => {
  const { execFileSync } = require('node:child_process');
  const { claude } = require('../src/agents');
  const { runCommand } = require('../src/commands');
  const root = path.join(fs.realpathSync(dir), 'main-model');
  const folder = path.join(root, 'farm');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=A', '-c', 'user.email=a@example.com', ...args], { cwd: folder, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  fs.mkdirSync(folder, { recursive: true });
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', path.join(root, 'server')]);
  git('init', '-q', '-b', 'main');
  git('remote', 'add', 'origin', path.join(root, 'server'));
  git('commit', '-q', '--allow-empty', '-m', 'Start');
  git('push', '-q', 'origin', 'main');

  const submitted = [];
  const app = {
    dropQuestion: async () => {}, ws: async (url) => url, comment: async () => 'note',
    stageOf: async () => ({ stage: 'saved', stageAt: 'later', parts: [] }),
    request: async (method, url) => {
      submitted.push(url);
      return { model: { ...model, stage: 'saved', versions: [], parts: [] } };
    },
  };
  let act;
  let runApp;
  const prompts = [];
  t.mock.method(require('../src/commands'), 'serve', (given) => {
    runApp = given;
    return { dir: path.join(root, 'run'), stop: () => fs.rmSync(path.join(root, 'run'), { recursive: true, force: true }) };
  });
  t.mock.method(claude, 'command', ({ prompt }) => {
    prompts.push(prompt);
    return { bin: process.execPath, args: ['-e', act] };
  });
  const r = Object.assign(runner(), { tracker: async () => ({ app, viewerId: 'c' }), soon() {} });
  // A shared project: the commits of a model still do not go to refs/domovoi/.
  const p = { id: 'farm', enabled: true, folder, pushMain: true, shared: true };
  const s = { ...settings, projects: { Farm: p } };
  const run = async (job, lines, during) => {
    act = `const git = (...a) => require('child_process').execFileSync('git', ['-c', 'user.name=A', '-c', 'user.email=a@example.com', ...a]); ${lines}; console.log(JSON.stringify({ type: 'result', is_error: false })); setTimeout(() => {}, 60000)`;
    const running = r.run(s, 'Farm', job);
    const live = r.running.get('DOM-1');
    while (!live.child || live.child.stdout.bytesRead === 0) await new Promise((resolve) => setTimeout(resolve, 20));
    await during();
    live.child.kill();
    await running;
  };
  const submit = () => runCommand(runApp, ['model-submit', 'DOM-1'], undefined, []);
  const at = async (stage) => (await staged([{ ...model, assignee: person, stage }]));

  const [save] = r.projectJobs(s, ['claude'], 'Farm', [], await at('saving'));
  await run(save, `git('checkout', '-q', '-b', 'pig'); require('fs').writeFileSync('pig.glb', 'pig'); git('add', '-A'); git('commit', '-q', '-m', 'Add the pig')`, async () => {
    await assert.rejects(submit(), /not in origin\/main on the server yet/);
  });
  assert.match(prompts[0], /takes `domovoi model-submit DOM-1` only once/);
  assert.ok(!prompts[0].includes('{{'));
  assert.deepEqual(submitted, []);
  assert.deepEqual(r.state.unlanded['DOM-1'], [git('rev-parse', 'pig')]);
  assert.equal(git('ls-remote', 'origin', 'refs/domovoi/*'), '');

  // The owner's answer comes to a comment run; the comment itself may be from before the model was accepted.
  r.state.pending['DOM-1'] = { title: 'Pig', project: 'Farm', comments: [{ agent: 'claude', thread: '1', body: 'Push it' }], model: { agent: 'claude', stage: 'model_review' } };
  const [reply] = r.projectJobs(s, ['claude'], 'Farm', [], await at('saving'));
  assert.equal(reply.kind, 'comment');
  await run(reply, '0', async () => {
    await assert.rejects(submit(), /stays where it is/);
    git('push', '-q', 'origin', 'pig:main');
    await submit();
  });
  assert.deepEqual(submitted, ['/models/DOM-1/submit']);
  assert.deepEqual(r.state.unlanded, {});

  // Other stages leave nothing in the repository, and without the setting a commit may stay on this computer.
  for (const stage of ['modeling', 'saving']) {
    p.pushMain = stage === 'modeling';
    r.state.videos = {};
    const [job] = r.projectJobs(s, ['claude'], 'Farm', [], await at(stage));
    await run(job, `git('commit', '-q', '--allow-empty', '-m', 'Only here')`, submit);
    assert.doesNotMatch(prompts.at(-1), /on the server/);
  }
  assert.equal(submitted.length, 3);
});

test('a stage whose agent has asked another role goes on in the same session once the result is there', async (t) => {
  const { claude } = require('../src/agents');
  const { runCommand } = require('../src/commands');
  const drawn = { type: 'unstarted' };
  const said = [];
  const app = {
    dropQuestion: async () => {}, ws: async (url) => url, comment: async (id, text) => void said.push(text),
    stageOf: async () => ({ stage: 'modeling', stageAt: model.stageAt, assignee: 'c', parts: [] }),
    request: async () => ({ granted: true, requests: [] }),
  };
  let asks = true;
  const calls = [];
  t.mock.method(require('../src/commands'), 'serve', (given) => {
    if (asks) runCommand(given, ['ask', 'DOM-1', '--role', 'Artist'], '[{"title": "Tail", "task": "From four sides."}]', []);
    return { dir: path.join(dir, 'asks'), stop() {} };
  });
  t.mock.method(claude, 'command', (options) => {
    calls.push(options);
    return { bin: process.execPath, args: ['-e', "console.log(JSON.stringify({ type: 'result', is_error: false }))"] };
  });
  const r = Object.assign(runner(), { tracker: async () => ({ app, viewerId: 'c' }), soon() {} });
  const s = { ...settings, projects: { Farm: { id: 'farm', enabled: true, folder: dir } } };
  const now = () => staged([{ ...model, stage: 'modeling', assignee: person, blockedBy: [{ identifier: 'DOM-2', status: drawn }] }]);
  const jobs = async () => r.projectJobs(s, ['claude'], 'Farm', [], await now());
  assert.deepEqual((await now())[0].blockedBy, ['DOM-2']);

  const [first] = await jobs();
  await r.run(s, 'Farm', first);
  const [again] = await jobs();
  assert.ok(again, 'the stage is not done');
  assert.deepEqual(said, [], 'nobody is told that it was not handed on');

  asks = false;
  drawn.type = 'completed';
  assert.deepEqual((await now())[0].blockedBy, []);
  await r.run(s, 'Farm', again);
  assert.deepEqual([calls[1].session, calls[1].resume], [calls[0].session, true]);
  assert.deepEqual(await jobs(), []);
  assert.equal(said.length, 1);
});

test('without a main branch on a server the run fails with the reason and leaves no conversation to resume', async (t) => {
  const { execFileSync } = require('node:child_process');
  const folder = path.join(dir, 'no-server');
  fs.mkdirSync(folder);
  execFileSync('git', ['init', '-q'], { cwd: folder });
  const command = t.mock.method(require('../src/agents').claude, 'command', () => { throw new Error('unexpected launch'); });
  const app = { assign: async () => {}, dropQuestion: async () => {} };
  const r = Object.assign(runner(), { tracker: async () => ({ app }), soon() {} });
  const s = { ...on(step('work', 'claude', 'Todo')), projects: { Farm: { id: 'farm', enabled: true, folder, pushMain: true } } };
  const [job] = r.projectJobs(s, ['claude'], 'Farm', [{ ...model, state: { name: 'Todo' } }], []);
  await r.run(s, 'Farm', job);
  assert.equal(command.mock.callCount(), 0);
  assert.deepEqual(r.state.sessions, {});
  assert.match(Object.values(r.state.failed)[0], /main branch on the server/);
});

test('the issue goes to the status for work as the agent starts, and stays where it is on a retry', async () => {
  const store = require('../src/store');
  const { claude } = require('../src/agents');
  const original = { command: claude.command, local: store.loadSettings };
  const patched = [];
  const site = {
    criteria, analysisQueue: async () => [], comments: async () => [], staged: async () => [], dropQuestion: async () => {},
    issues: async () => [{ ...model, state: { name: 'Todo' } }],
    assign: async (id, user, status) => patched.push([id, user, status]),
  };
  const conf = { ...on(step('work', 'claude', 'Todo', 'In Review', { progress: 'In Progress', progressId: 'in-progress' })),
    projects: { Farm: { enabled: true, folder: dir } }, agents: { claude: {} }, maxParallel: 1 };
  const r = Object.assign(runner(), { site, mine: { claude: 'c' }, ready: () => true, settings: () => conf,
    readWork: async () => {}, tracker: async () => ({ app: site, viewerId: 'c' }), follow() {}, soon() {} });
  try {
    store.loadSettings = () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' });
    claude.command = () => ({ bin: process.execPath, args: ['-e', 'process.exit(1)'] });
    await r.tick();
    await once(r, 'idle');
    assert.ok(r.state.retry['DOM-1'], 'a failed run goes again');
    site.issues = async () => [];
    await r.tick();
    await once(r, 'idle');
    assert.deepEqual(patched, [['DOM-1', 'c', 'in-progress'], ['DOM-1', 'c', null]]);
  } finally {
    claude.command = original.command;
    store.loadSettings = original.local;
  }
});

test('a downloaded update holds new runs back while the queue is still made', async () => {
  const store = require('../src/store');
  const local = store.loadSettings;
  const r = runner();
  const projects = [{ id: 'Farm', name: 'Farm', build: { stage: 'references' } }];
  const site = {
    analysisQueue: async () => [], comments: async () => [],
    issues: async () => [],
    staged: async (kind) => (kind === 'build' ? [{ ...model, project: { name: 'Farm' }, kind, stage: 'references', assignee: 'x' }] : []),
  };
  const settings = work.resolve({ projects: ['Farm'], agents: [], path: [] }, { projects, statuses: [] }, {});
  const started = [];
  let holds = true;
  try {
    store.loadSettings = () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' });
    Object.assign(r, { site, mine: { codex: 'x' }, readWork: async () => {}, follow: () => {}, ready: () => true, holds: () => holds,
      run: (s, project, job) => started.push(job.id),
      settings: () => ({ ...settings, maxParallel: 2, agents: { codex: {} }, projects: { Farm: { ...settings.projects.Farm, folder: '/farm' } } }) });
    await r.tick();
    assert.deepEqual([r.queue.map((job) => job.id), started], [['DOM-1'], []]);
    holds = false;
    await r.tick();
    assert.deepEqual(started, ['DOM-1']);
  } finally {
    store.loadSettings = local;
  }
});

test('the stream of changes tells a release and a look at the computer apart from changes', async (t) => {
  const site = new DomovoiApp('http://site', 'key');
  site.slug = 'ws';
  const chunks = ['data: changed\n\n', ':\n\ndata: release\n\n', 'data: release\n\ndata: changed\n\n', 'data: computer\n\n'];
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({ pull(c) { chunks.length ? c.enqueue(new TextEncoder().encode(chunks.shift())) : c.close(); } })));
  const seen = [];
  await site.changes(() => seen.push('changed'), new AbortController().signal, () => seen.push('release'), () => seen.push('computer'));
  assert.deepEqual(seen, ['changed', 'release', 'release', 'changed', 'computer']);
});

test('idea research runs without a project or tracker tools and only shares findings with the final analyst', async (t) => {
  const store = require('../src/store');
  const { claude } = require('../src/agents');
  const analyses = require('../src/analyses');
  const conf = { ...settings, projects: {}, maxParallel: 1, limitRunsPerDay: true, maxRunsPerDay: 3 };
  const calls = [];
  const results = {};
  const stages = ['naming', 'market', 'strategy'];
  const site = {
    site: 'http://site', slug: 'ws', issues: async () => [], staged: async () => [], comments: async () => [],
    analysisQueue: async () => stages.length ? [{ id: 'id', stage: stages[0], attempt: 0 }] : [],
    claimAnalysis: async ({ stage }) => ({ claim: stage, brief: { type: 'site', idea: 'Bookings' }, sections: results }),
    submitAnalysis: async (_, claim, section) => {
      assert.equal(claim, stages.shift());
      results[claim] = section;
    },
  };
  t.mock.method(store, 'loadSettings', () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' }));
  t.mock.method(analyses, 'domains', async () => [{ domain: 'example.com', status: 'registered' }]);
  t.mock.method(claude, 'command', (options) => {
    calls.push(options);
    const event = { type: 'result', result: JSON.stringify({ summary: 'private finding', domains: [] }) };
    return { bin: process.execPath, args: ['-e', 'console.log(JSON.stringify(' + JSON.stringify(event) + '))'] };
  });
  const r = Object.assign(runner(), { site, mine: { claude: 'c' }, ready: () => true, settings: () => conf,
    readWork: async () => {}, tracker: async () => ({ app: site }), follow() {}, soon() {} });
  conf.paused = true;
  await r.tick();
  assert.equal(r.running.size, 0);
  assert.equal(r.queue[0].url, 'http://site/w/ws/analysis/id');
  conf.paused = false;
  for (let i = 0; i < 3; i++) {
    await r.tick();
    await once(r, 'idle');
  }
  assert.equal(calls.length, 3);
  assert.equal(new Set(calls.map(c => c.session)).size, 3);
  assert.ok(calls.every(c => c.research && !c.toolsUrl && !fs.existsSync(c.folder)));
  assert.match(calls[0].prompt, /Website:.*search intent/);
  assert.doesNotMatch(calls[1].prompt, /private finding/);
  assert.match(calls[2].prompt, /private finding/);
  assert.equal(results.naming.domains[0].status, 'registered');
  assert.deepEqual(r.state.sessions, {});
});

test('deleted analyses stop downloading and lose only their own runs and logs, even after reconnecting', async (t) => {
  const store = require('../src/store');
  const site = 'http://site/w/cleanup';
  const id = require('crypto').randomUUID();
  const liveId = require('crypto').randomUUID();
  const keep = require('crypto').randomUUID();
  const run = (issue, home = site) => ({ issue, kind: 'analysis', agent: 'claude', site: home });
  const history = store.readRuns();
  const other = run(require('crypto').randomUUID(), 'http://site/w/other');
  const kept = run(keep);
  const late = { ...kept, kind: 'work', issue: 'DOM-7' };
  for (const entry of [run(id), other, run(id), kept]) store.appendRun(entry);
  for (const issue of [id, keep]) fs.writeFileSync(store.logFile('claude', issue), 'private');
  const app = {
    claimAnalysis: async () => ({ attachments: [{ id: 'file', fileName: 'test.txt', downloadUrl: 'https://storage.test/file' }] }),
    missingAnalyses: async ids => {
      assert.deepEqual(ids, [id, keep, liveId]);
      store.appendRun(late);
      return [id, liveId];
    },
  };
  const ready = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', (_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')));
    ready.resolve();
  }));
  const r = Object.assign(runner(), { site: app, tracker: async () => ({ app }), soon() {} });
  r.state.site = site;
  r.state.sentRuns = store.readRuns().length;
  const active = r.run(settings, '', { id: liveId, stage: 'market', kind: 'analysis', agent: 'claude', title: 'Market' });
  await ready.promise;
  const folder = r.running.get(liveId).folder;
  await r.cleanAnalyses(store.readRuns());
  await active;
  assert.deepEqual(store.readRuns(), [...history, other, kept, late]);
  assert.equal(r.state.sentRuns, history.length + 2);
  assert.ok(!fs.existsSync(folder));
  assert.ok(!fs.existsSync(store.logFile('claude', id)));
  assert.ok(!fs.existsSync(store.logFile('claude', liveId)));
  assert.ok(fs.existsSync(store.logFile('claude', keep)));
});

test('research reads long input and files in a disposable folder without sharing signed links', async (t) => {
  const { claude } = require('../src/agents');
  const brief = { type: 'app', idea: '🌍'.repeat(20000) };
  const attachments = ['AGENTS.md', 'clip.mp4', 'photo.jpg'].map((fileName, id) => ({
    id, fileName, contentType: 'application/octet-stream', downloadUrl: 'https://storage.test/private/' + id,
  }));
  t.mock.method(globalThis, 'fetch', async url => new Response('private data ' + url.at(-1)));
  let folder, submitted;
  const app = {
    claimAnalysis: async () => ({ brief, attachments, sections: {}, claim: 'lease' }),
    submitAnalysis: async (_, claim, result) => { submitted = result; },
  };
  const r = Object.assign(runner(), { tracker: async () => ({ app }), soon() {} });
  t.mock.method(claude, 'command', options => {
    folder = options.folder;
    assert.ok(options.analysisFiles && !options.toolsUrl);
    assert.match(options.prompt, /input\.json/);
    const input = fs.readFileSync(path.join(folder, 'input.json'), 'utf8');
    assert.doesNotMatch(input + options.prompt, /storage\.test/);
    const saved = JSON.parse(input);
    assert.equal(saved.brief.idea, brief.idea);
    assert.deepEqual(saved.files.map(f => f.name), attachments.map(f => f.fileName));
    for (const [i, file] of saved.files.entries()) {
      assert.match(path.basename(file.path), /^attachment\./);
      assert.equal(fs.readFileSync(path.join(folder, file.path), 'utf8'), 'private data ' + i);
    }
    const event = { type: 'result', result: JSON.stringify({ summary: 'Done' }) };
    return { bin: process.execPath, args: ['-e', 'console.log(JSON.stringify(' + JSON.stringify(event) + '))'] };
  });
  await r.run(settings, '', { id: 'with-files', stage: 'market', kind: 'analysis', agent: 'claude', title: 'Market' });
  assert.deepEqual(submitted, { summary: 'Done' });
  assert.ok(!fs.existsSync(folder));
});

test('an empty domain skips registry requests and discards any suggested domains', async (t) => {
  const { domains, section } = require('../src/analyses');
  const fetch = t.mock.method(globalThis, 'fetch', async () => assert.fail('unexpected lookup'));
  const checks = await domains({ domain: '', type: 'game' });
  assert.deepEqual(section('{"domains":["example.com"]}', checks).domains, []);
  assert.equal(fetch.mock.callCount(), 0);
});

test('registry failures and unrelated responses do not make a domain available', async (t) => {
  const { lookup, domains, jobs, prompt } = require('../src/analyses');
  const check = async (status, data) => {
    t.mock.method(globalThis, 'fetch', async () => Response.json(data, { status }));
    return lookup('example.com', 'https://example.com');
  };
  assert.equal(await check(200, { objectClassName: 'domain', ldhName: 'EXAMPLE.COM' }), 'registered');
  assert.equal(await check(200, { objectClassName: 'domain', ldhName: 'other.com' }), 'unknown');
  assert.equal(await check(404, { errorCode: 404 }), 'missing');
  assert.equal(await check(404, {}), 'unknown');
  assert.equal(await check(429, { errorCode: 429 }), 'unknown');
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404, headers: { 'Content-Type': 'application/rdap+json' } }));
  assert.equal(await lookup('example.com', 'https://example.org'), 'missing');
  const ru = (page) => {
    t.mock.method(globalThis, 'fetch', async () => new Response(page));
    return lookup('example.ru', 'https://example.org');
  };
  assert.equal(await ru('domain: EXAMPLE.RU\nstate: REGISTERED, NOT DELEGATED'), 'registered');
  assert.equal(await ru('domain: OTHER.RU\nstate: REGISTERED'), 'unknown');
  assert.equal(await ru('<input name="domain" value="example.ru"><b>Ничего не найдено</b>'), 'missing');
  assert.equal(await ru('Access limited'), 'unknown');
  await assert.rejects(domains({ domain: 'test\r\nhello' }));
  const r = runner();
  assert.match(prompt({ brief: { type: 'game' } }, 'market', null, r.template.bind(r)), /Game: genre.*Steam/);
  const list = ['naming', 'market', 'strategy'].map((stage, i) => ({ id: String(i), stage, attempt: 0 }));
  assert.deepEqual(jobs(list, {}, ['claude', 'codex'], new Map()).map(j => j.agent), ['claude', 'codex', 'claude']);
  const chosen = list.map((job) => ({ ...job, agentId: 'site-codex' }));
  const ours = new Map([['site-codex', 'codex']]);
  assert.deepEqual(jobs(chosen, {}, ['claude', 'codex'], new Map(), ours).map(j => j.agent), ['codex', 'codex', 'codex']);
  assert.deepEqual(jobs(chosen, {}, ['claude'], new Map(), new Map()), [], 'the chosen agent is off');
});

test('market research passes the catalog to the review analyst, then both sections to strategy', async () => {
  const { prompt, jobs } = require('../src/analyses');
  const site = new DomovoiApp('http://site', 'key');
  site.slug = 'ws';
  const stages = ['landscape', 'preferences', 'opportunities'];
  site.request = async (method, url) => {
    assert.equal(method, 'GET');
    assert.match(url, /analyses\/queue\?market=true&decision=true&optionalDomain=true&attachments=true&agents=true$/);
    return { jobs: stages.map((stage, index) => ({ id: String(index), stage, attempt: 0 })) };
  };
  const queue = jobs(await site.analysisQueue(), site, ['claude', 'codex'], new Map());
  assert.deepEqual(queue.map(j => j.stage), stages);
  const r = runner();
  for (const type of ['site', 'game', 'app', 'other']) {
    const brief = { mode: 'market', topic: 'sandbox', type };
    const sections = {};
    const task = (stage, sample) => prompt({ brief, sections }, stage, undefined, r.template.bind(r), sample);
    assert.match(task('landscape'), /catalog.*category tags/);
    sections.landscape = { competitors: [{ name: 'Example studio' }] };
    const reviews = task('preferences', [{ excerpt: 'Sample text' }]);
    assert.match(reviews, /Example studio/);
    assert.match(reviews, /Sample text/);
    assert.match(reviews, /ONE-BASED/);
    sections.preferences = { pains: [{ title: 'Weak onboarding' }] };
    assert.match(task('opportunities'), /Weak onboarding/);
    assert.doesNotMatch(task('opportunities'), /Sample text/);
  }
});

test('final analyses request concise highlights and only research models earnings', () => {
  const { prompt } = require('../src/analyses');
  const r = runner();
  const task = (stage, mode) => prompt({ brief: { type: 'game', mode } }, stage, null, r.template.bind(r));
  for (const text of [task('strategy', 'idea'), task('opportunities', 'market')]) {
    assert.match(text, /"highlights".*"nextStep"/);
    assert.match(text, /Always return calculated numbers/);
    assert.match(text, /"assumed":\["price","unitCost","fixedCosts","sales"\]/);
    assert.doesNotMatch(text, /"economics":\{"missing"/);
    assert.match(text, /"unitCost".*"fixedCosts".*"sales":\[low,base,high\]/);
    assert.match(text, /12 months/);
  }
  const decision = task('conclusion', 'decision');
  assert.match(decision, /"highlights"/);
  assert.doesNotMatch(decision, /"economics"/);
  assert.doesNotMatch(task('market', 'idea'), /"highlights"|"economics"/);
  assert.match(task('market', 'idea'), /"match":\{"audience":2,"need":1,"offer":0,"price":null/);
  assert.doesNotMatch(task('landscape', 'market'), /"match"/);
});

test('Steam observations use official endpoints and keep missing metrics distinct from zero', async (t) => {
  const steam = require('../src/analysis-steam');
  const items = ['12', '13', '14'].map(id => ({ name: id, url: 'https://store.steampowered.com/app/' + id + '/test/' }));
  items.push({ name: 'other', url: 'https://store.steampowered.com.example.org/app/1/' });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(url);
    const target = new URL(url);
    assert.equal(target.origin, 'https://api.steampowered.com');
    if (target.pathname.includes('GetAppReviews')) {
      const { appid } = JSON.parse(target.searchParams.get('input_json'));
      return Response.json({ response: { reviews: appid === 12 ? [
        { author: { steamid: '76561198000000000' }, review: 'hello', timestamp_created: 100 },
      ] : [] } });
    }
    if (url.endsWith('13')) return new Response(null, { status: 429 });
    if (url.endsWith('14')) throw new Error('offline');
    return Response.json({ response: { result: 1, player_count: 0 } });
  });
  await steam.online(items);
  assert.equal(items[0].activity.value, 0);
  assert.equal(items[1].activity, null);
  assert.equal(items[2].activity, null);
  assert.equal(items[3].activity, undefined);
  assert.deepEqual(await steam.reviews(items), [{ product: '12', excerpt: 'hello', created: 100,
    url: 'https://steamcommunity.com/profiles/76561198000000000/recommended/12/' }]);
  assert.equal(calls.length, 6);
});

test('a projectless market run enriches Steam evidence before the next stage and skips registry checks', async (t) => {
  const store = require('../src/store');
  const { claude } = require('../src/agents');
  const steam = require('../src/analysis-steam');
  const analyses = require('../src/analyses');
  const conf = { ...settings, projects: {}, maxParallel: 1 };
  const stages = ['landscape', 'preferences', 'opportunities'];
  const sections = {};
  const brief = { type: 'game', mode: 'market', topic: 'Sandbox', platform: 'Steam' };
  const site = {
    site: 'http://site', slug: 'ws', issues: async () => [], staged: async () => [], comments: async () => [],
    analysisQueue: async () => [{ id: 'test', stage: stages[0], attempt: 0 }],
    claimAnalysis: async ({ stage }) => ({ claim: stage, brief, sections }),
    submitAnalysis: async (_, claim, section) => {
      assert.equal(claim, stages.shift());
      sections[claim] = section;
    },
  };
  t.mock.method(store, 'loadSettings', () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' }));
  t.mock.method(analyses, 'domains', async () => assert.fail('market research never requests a domain'));
  t.mock.method(steam, 'online', async items => { items[0].activity = { value: 15 }; });
  t.mock.method(steam, 'reviews', async items => {
    assert.equal(items[0].activity.value, 15);
    return [{ excerpt: 'Loved building' }];
  });
  const prompts = [];
  t.mock.method(claude, 'command', ({ prompt }) => {
    prompts.push(prompt);
    const answer = stages[0] === 'landscape' ? { competitors: [{ name: 'Town' }] } : { method: 'Player interviews' };
    const event = { type: 'result', result: JSON.stringify(answer) };
    return { bin: process.execPath, args: ['-e', 'console.log(JSON.stringify(' + JSON.stringify(event) + '))'] };
  });
  const r = Object.assign(runner(), { site, mine: { claude: 'c' }, ready: () => true, settings: () => conf,
    readWork: async () => {}, tracker: async () => ({ app: site }), follow() {}, soon() {} });
  for (let i = 0; i < 3; i++) {
    await r.tick();
    await once(r, 'idle');
  }
  assert.match(prompts[1], /Loved building/);
  assert.match(prompts[2], /Player interviews/);
  assert.doesNotMatch(prompts[2], /Loved building/);
  assert.ok(sections.opportunities);
  assert.equal(analyses.domains.mock.callCount(), 0);
});

test('a decision uses the saved project, then compares both options before recommending a test', async (t) => {
  const store = require('../src/store');
  const { claude } = require('../src/agents');
  const analyses = require('../src/analyses');
  const conf = { ...settings, projects: {}, maxParallel: 1 };
  const stages = ['context', 'comparison', 'conclusion'];
  const brief = { mode: 'decision', type: 'game', projectId: 'game', project: { name: 'Rugs', description: 'Co-op cleaning' },
    current: 'Generated from seed', change: 'One fixed world', focus: 'Replay value' };
  const sections = {};
  const site = {
    site: 'http://site', slug: 'ws', issues: async () => [], staged: async () => [], comments: async () => [],
    analysisQueue: async () => [{ id: 'decision', stage: stages[0], attempt: 0 }],
    claimAnalysis: async ({ stage }) => ({ claim: stage, brief, sections }),
    submitAnalysis: async (_, claim, section) => {
      assert.equal(claim, stages.shift());
      sections[claim] = section;
    },
  };
  t.mock.method(store, 'loadSettings', () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' }));
  t.mock.method(analyses, 'domains', async () => assert.fail('no domain checks'));
  const calls = [];
  t.mock.method(claude, 'command', options => {
    calls.push(options);
    const answer = { context: { baseline: 'Fresh map' }, comparison: { current: { benefit: 'Discovery' } }, conclusion: { verdict: 'test' } };
    const event = { type: 'result', result: JSON.stringify(answer[stages[0]]) };
    return { bin: process.execPath, args: ['-e', 'console.log(JSON.stringify(' + JSON.stringify(event) + '))'] };
  });
  const r = Object.assign(runner(), { site, mine: { claude: 'c' }, ready: () => true, settings: () => conf,
    readWork: async () => {}, tracker: async () => ({ app: site }), follow() {}, soon() {} });
  for (let i = 0; i < 3; i++) {
    await r.tick();
    await once(r, 'idle');
  }
  assert.ok(calls.every(c => c.analysis && !c.toolsUrl && !fs.existsSync(c.folder)));
  assert.deepEqual(calls.map(c => c.research), [true, false, false]);
  assert.match(calls[0].system, /Never search project names/);
  assert.match(calls[0].prompt, /Co-op cleaning.*Generated from seed.*One fixed world.*Replay value/);
  assert.doesNotMatch(calls[0].prompt, /Compare reviews, pricing/);
  assert.match(calls[1].prompt, /Fresh map/);
  assert.match(calls[1].prompt, /first session and returning players/);
  assert.match(calls[2].prompt, /Fresh map.*Discovery/);
  assert.match(calls[2].prompt, /keep\|change\|test/);
  assert.match(calls[2].prompt, /adoptIf.*stopIf/);
  assert.deepEqual(sections.conclusion, { verdict: 'test' });
});

test("the owner's rules go before the task, through a file for Antigravity, and never into the project", async (t) => {
  const { withRules } = Runner.prototype;
  const runDir = fs.mkdtempSync(path.join(dir, 'rules-'));
  const asked = [];
  const app = (text) => ({ rules: async (project, role) => (asked.push(role === undefined ? project : [project, role]), text) });
  assert.equal(await withRules(app(''), 'farm', 'claude', runDir, 'Do it'), 'Do it');
  assert.equal(await withRules(app('Never push.'), 'farm', 'codex', runDir, 'Do it'), 'Never push.\n\n# Your task\n\nDo it');
  assert.deepEqual(fs.readdirSync(runDir), []);
  const prompt = await withRules(app('Never push.'), 'farm', 'antigravity', runDir, 'Do it');
  const file = path.join(runDir, 'rules.md');
  assert.ok(prompt.includes(file) && !prompt.includes('Never push.'));
  assert.equal(fs.readFileSync(file, 'utf8'), 'Never push.');
  assert.deepEqual(asked, ['farm', 'farm', 'farm']);

  // A run is told them, and its `domovoi issue` does not repeat those of the project.
  const seen = [];
  t.mock.method(require('../src/agents').claude, 'command', ({ prompt }) => (seen.push(prompt), { bin: process.execPath, args: ['-e', 'console.log(JSON.stringify({ type: "result", is_error: false }))'] }));
  const site = { ...app('Never push.'), assign: async () => {}, dropQuestion: async () => {} };
  const served = t.mock.method(require('../src/commands'), 'serve');
  const r = Object.assign(runner(), { withRules, tracker: async () => ({ app: site }), soon() {} });
  const s = { ...on(step('work', 'claude', 'Todo')), projects: { Farm: { id: 'farm', enabled: true, folder: runDir } } };
  const [job] = r.projectJobs(s, ['claude'], 'Farm', [{ ...model, state: { name: 'Todo' } }], []);
  await r.run(s, 'Farm', job);
  assert.match(seen[0], /^Never push\.\n\n# Your task\n\nTake issue DOM-1/);
  assert.equal(served.mock.calls[0].arguments[0].ruled, true);
});

test('a site before the rules gives none', async () => {
  const site = new DomovoiApp('http://site', 'key');
  site.slug = 'ws';
  const paths = [];
  const answer = (status) => (site.request = async (_, url) => { paths.push(url); throw Object.assign(new Error('no'), { status }); });
  answer(404);
  assert.equal(await site.rules('farm'), '');
  answer(500);
  await assert.rejects(site.rules(), { status: 500 });
  assert.deepEqual(paths, ['/workspaces/ws/rules/text?project=farm', '/workspaces/ws/rules/text']);
  site.request = async (_, url) => (paths.push(url), { text: 'All.', role: 'Draw.' });
  assert.deepEqual([await site.rules('farm', ''), await site.craft('farm', 'checker')], ['All.', 'Draw.']);
  assert.deepEqual(paths.slice(2), ['/workspaces/ws/rules/text?project=farm&role=', '/workspaces/ws/rules/text?project=farm&role=checker']);
});

test('a pause keeps its jobs in the queue and stops the runs started before it, not one started by hand since', async () => {
  const store = require('../src/store');
  const local = store.loadSettings;
  const r = runner();
  const at = Date.now() - 60_000;
  const projects = { Farm: { id: 'p1', enabled: true, folder: '/farm' }, Shop: { id: 'p2', enabled: true, folder: '/shop' } };
  const issue = (identifier, project) => ({ identifier, title: identifier, updatedAt: '2026-01-01T10:00:00Z', state: { name: 'Todo' }, project: { name: project } });
  const site = {
    analysisQueue: async () => [], comments: async () => [], stageOf: async () => ({}),
    issues: async () => [issue('DOM-1', 'Farm'), issue('DOM-2', 'Shop')],
    staged: async () => [],
  };
  const pause = { id: 'x', project: 'Farm', work: null, issue: null, stop: true, until: null, at };
  // An older pause of the same work that lets runs finish does not stand in the way of the one that stops them.
  const gentle = { id: 'y', project: null, work: null, issue: 'DOM-3', stop: false, until: null, at: at - 5000 };
  const earlier = { id: 'DOM-3', kind: 'work', project: 'Farm', projectId: 'p1', folder: '/farm', started: at - 1000 };
  const byHand = { id: 'DOM-4', kind: 'work', project: 'Farm', projectId: 'p1', folder: '/farm', started: at + 1000 };
  r.running.set(earlier.id, earlier).set(byHand.id, byHand);
  const started = [];
  try {
    store.loadSettings = () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' });
    r.state.site = store.home(store.loadSettings());
    Object.assign(r, { site, mine: { codex: 'x' }, readWork: async () => {}, follow: () => {}, ready: () => true, run: (s, project, job) => started.push(job.id),
      settings: () => ({ ...settings, maxParallel: 5, pauses: [gentle, pause], agents: { codex: {} }, projects, paths: { Farm: [step('work', 'codex', 'Todo')], Shop: [step('work', 'codex', 'Todo')] } }) });
    await r.tick();
    assert.equal(earlier.stopped, 'paused on the site');
    assert.equal(byHand.stopped, undefined);
    assert.deepEqual(r.queue.map((j) => [j.id, j.paused]), [['DOM-1', true], ['DOM-2', false]]);
    assert.deepEqual(started, ['DOM-2']);
  } finally {
    store.loadSettings = local;
  }
});

test('an issue waits in the queue until its blockers are closed; a comment on it and a start by hand do not', async () => {
  const store = require('../src/store');
  const local = store.loadSettings;
  const r = runner();
  const tracker = new DomovoiApp('http://site', 'key');
  tracker.slug = 'ws';
  const blocker = { identifier: 'DOM-1', status: { name: 'In Progress', type: 'started' } };
  const row = (identifier, status, blockedBy) => ({ identifier, title: identifier, priority: 0, createdAt: identifier, updatedAt: '2026-01-01T10:00:00Z', status: { name: status }, project: { name: 'Farm' }, blockedBy });
  const list = [row('DOM-2', 'Todo', [blocker]), row('DOM-3', 'Backlog', [blocker]), row('DOM-4', 'Todo')];
  tracker.request = async () => ({ issues: list });
  const site = { analysisQueue: async () => [], comments: async () => [], stageOf: async () => ({}), staged: async () => [], issues: (...args) => tracker.issues(...args) };
  const conf = { ...settings, maxParallel: 5, agents: { codex: {} }, projects: { Farm: { id: 'p1', enabled: true, folder: '/farm' } },
    paths: { Farm: [step('work', 'codex', 'Todo'), step('groom', 'codex', 'Backlog', 'Todo')] } };
  let started = [];
  try {
    store.loadSettings = () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' });
    r.state.site = store.home(store.loadSettings());
    Object.assign(r, { site, mine: { codex: 'x' }, readWork: async () => {}, follow: () => {}, ready: () => true, settings: () => conf,
      run: (s, project, job) => started.push([job.id, job.kind]) });
    await r.tick();
    assert.deepEqual(started, [['DOM-4', 'work']]);
    assert.deepEqual(r.queue.map((j) => [j.id, j.blockedBy]), [['DOM-2', ['DOM-1']], ['DOM-4', []], ['DOM-3', ['DOM-1']]]);

    started = [];
    r.start = () => setImmediate(() => r.emit('status'));
    await r.startNow('DOM-2');
    assert.deepEqual(started, [['DOM-2', 'work']]);

    started = [];
    r.state.pending['DOM-2'] = { title: 'DOM-2', project: 'Farm', status: 'Todo', comments: [{ thread: 't', body: 'Why?', agent: 'codex' }] };
    await r.tick();
    assert.deepEqual(started, [['DOM-2', 'comment'], ['DOM-4', 'work']]);
    r.state.pending = {};

    for (const type of ['completed', 'canceled']) {
      started = [];
      blocker.status.type = type;
      await r.tick();
      assert.deepEqual(started.map(([id]) => id).sort(), ['DOM-2', 'DOM-3', 'DOM-4'], type);
    }
  } finally {
    store.loadSettings = local;
  }
});

test('the load of the computer sets the heavy slots only when the owner leaves it to the load', async () => {
  const r = runner();
  let heavyAuto = false;
  r.settings = () => ({ maxHeavy: 4, heavyMinutes: 60, heavyAuto });
  assert.equal(r.heavy.slots(), 4);
  heavyAuto = true;
  assert.equal(r.heavy.slots(), 1, 'until the load is read');
  r.running.set('DOM-1', { id: 'DOM-1', child: { pid: 42 } });
  r.heavy.take('DOM-1', { token: 'a', program: 'blender' });
  assert.equal(r.heavy.take('DOM-2', { token: 'b', program: 'blender' }).granted, false);
  let asked;
  r.capacity.look = async (roots) => {
    asked = [...roots];
    r.capacity.slots = 2;
  };
  await r.weigh();
  assert.deepEqual(asked, [['DOM-1', 42]]);
  assert.equal(r.heavy.snapshot().running.length, 2, 'the next one starts with the reading');
});

test('runs that wait for a heavy slot keep their places, and only light issues start past them', async (t) => {
  const store = require('../src/store');
  const r = runner();
  const projects = { Farm: { id: 'p1', enabled: true, folder: '/farm' } };
  const issue = (identifier, light) => ({ identifier, light, title: identifier, updatedAt: '2026-01-01T10:00:00Z', state: { name: 'Todo' }, project: { name: 'Farm' } });
  const run = (id, light = false) => r.running.set(id, { id, light, kind: 'work', project: 'Farm', projectId: 'p1', folder: '/farm' });
  const site = {
    analysisQueue: async () => [], comments: async () => [], stageOf: async () => ({}), staged: async () => [],
    issues: async () => [issue('DOM-5', false), issue('DOM-6', true), issue('DOM-7', false), issue('DOM-8', true), issue('DOM-9', true)],
  };
  const conf = { ...settings, maxParallel: 2, maxHeavy: 1, agents: { codex: {} }, projects, paths: { Farm: [step('work', 'codex', 'Todo')] } };
  const started = [];
  const wait = (id) => r.heavy.take(id, { token: id, program: 'blender' });
  t.mock.method(store, 'loadSettings', () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' }));
  r.state.site = store.home(store.loadSettings());
  Object.assign(r, { site, mine: { codex: 'x' }, readWork: async () => {}, follow: () => {}, ready: () => true, settings: () => conf,
    run: (s, project, job) => started.push(job.id) && run(job.id, job.light) });
  for (const id of ['DOM-1', 'DOM-2']) run(id);
  await r.tick();
  assert.deepEqual(started, [], 'both work');
  for (const id of ['DOM-1', 'DOM-2']) wait(id);
  assert.deepEqual(r.queued().map((j) => j.state), ['waits', 'next', 'waits', 'waits', 'waits']);
  await r.tick();
  assert.deepEqual(started, ['DOM-6'], 'one runs Blender, a light issue goes past the one that waits');
  r.heavy.take('DOM-0', { token: '0', program: 'blender' });
  r.heavy.release('DOM-1');
  r.heavy.release('DOM-2');
  for (const id of ['DOM-1', 'DOM-2']) wait(id); // both wait for a program of another run
  await r.tick();
  await r.tick();
  assert.deepEqual(started, ['DOM-6', 'DOM-8'], 'no more than twice maxParallel, and no usual issue');
  r.running.delete('DOM-1');
  r.running.delete('DOM-6');
  await r.tick();
  assert.deepEqual(started, ['DOM-6', 'DOM-8', 'DOM-6'], 'DOM-2 and DOM-8 fill both places for a usual one');
});

test('no more than three light issues run at once, and usual ones go on past them', async (t) => {
  const store = require('../src/store');
  const r = runner();
  const issue = (n, light) => ({ identifier: `DOM-${n}`, light, title: 'Work', updatedAt: '2026-01-01T10:00:00Z', state: { name: 'Todo' }, project: { name: 'Farm' } });
  const issues = [...Array.from({ length: 23 }, (_, i) => issue(i + 1, true)), issue(24, false)];
  const site = { analysisQueue: async () => [], comments: async () => [], stageOf: async () => ({}), staged: async () => [], issues: async () => issues };
  const conf = { ...settings, maxParallel: 6, agents: { codex: {} }, projects: { Farm: { id: 'p1', enabled: true, folder: '/farm' } }, paths: { Farm: [step('work', 'codex', 'Todo')] } };
  t.mock.method(store, 'loadSettings', () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' }));
  r.state.site = store.home(store.loadSettings());
  Object.assign(r, { site, mine: { codex: 'x' }, readWork: async () => {}, follow() {}, ready: () => true, settings: () => conf, run() {} });
  await r.tick();
  assert.deepEqual(r.queued().filter((j) => j.state === 'next').map((j) => j.id), ['DOM-1', 'DOM-2', 'DOM-3', 'DOM-24'], 'the queue shows what will start');
  r.run = (s, project, job) => r.running.set(job.id, { ...job, projectId: 'p1', folder: '/farm' });
  await r.tick();
  await r.tick();
  assert.deepEqual([...r.running.keys()], ['DOM-1', 'DOM-2', 'DOM-3', 'DOM-24']);
  r.running.delete('DOM-1');
  issues.shift();
  await r.tick();
  assert.deepEqual([...r.running.keys()], ['DOM-2', 'DOM-3', 'DOM-24', 'DOM-4']);
});

test('while memory runs short nothing new starts, and the queue goes on once there is enough', async (t) => {
  const store = require('../src/store');
  const machine = require('../src/machine');
  const GB = 1024 ** 3;
  const r = runner();
  const issue = (identifier) => ({ identifier, light: false, title: identifier, updatedAt: '2026-01-01T10:00:00Z', state: { name: 'Todo' }, project: { name: 'Farm' } });
  const site = { analysisQueue: async () => [], comments: async () => [], stageOf: async () => ({}), staged: async () => [], issues: async () => ['DOM-1', 'DOM-2', 'DOM-3', 'DOM-4'].map(issue) };
  const conf = { ...settings, maxParallel: 4, maxHeavy: 2, memoryGuard: true, agents: { codex: {} }, projects: { Farm: { id: 'p1', enabled: true, folder: '/farm' } }, paths: { Farm: [step('work', 'codex', 'Todo')] } };
  let used = 60;
  let woken = 0;
  t.mock.method(machine, 'memory', async () => ({ total: 64 * GB, used: used * GB, swap: null }));
  t.mock.method(store, 'loadSettings', () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' }));
  r.state.site = store.home(store.loadSettings());
  Object.assign(r, { site, mine: { codex: 'x' }, readWork: async () => {}, follow() {}, ready: () => true, settings: () => conf, soon: () => woken++,
    run: (s, project, job) => r.running.set(job.id, { ...job, projectId: 'p1', folder: '/farm', started: Date.now() }) });
  await r.tick();
  assert.equal(r.running.size, 0, 'an eighth of 64 GB stays free');
  assert.equal(r.queued()[0].state, 'memory');
  await r.weigh();
  assert.equal(woken, 0);
  used = 54;
  await r.weigh();
  await r.weigh();
  assert.equal(woken, 1, 'the queue is looked at again');
  await r.tick();
  assert.equal(r.running.size, 2, '2 GB to take, and each agent is counted before it takes its own');
  assert.equal(r.queued()[0].state, 'memory');
  // A heavy program counts in full too while it grows.
  used = 40;
  await r.weigh();
  assert.ok(r.heavy.take('DOM-1', { token: 'a', program: 'blender' }).granted);
  assert.equal(r.spare(), 8 * GB, '56 - 40 - 2 - 6');
  used = 43;
  await r.weigh();
  assert.equal(r.heavy.take('DOM-2', { token: 'b', program: 'blender' }).granted, false);
  conf.memoryGuard = false;
  await r.weigh();
  assert.ok(r.heavy.take('DOM-2', { token: 'b', program: 'blender' }).granted, 'the owner has switched it off');
  assert.equal(r.spare(), Infinity);
});

test('analyses and references run next to the others, outside the parallel and project limits', async (t) => {
  const store = require('../src/store');
  const farm = { name: 'Farm' };
  const issue = (n) => ({ identifier: `DOM-${n}`, light: false, title: 'Work', updatedAt: '2026-01-01T10:00:00Z', state: { name: 'Todo' }, project: farm });
  const staged = (n, kind, stage) => ({ ...model, identifier: `DOM-${n}`, kind, stage, stageAt: 'now', project: farm, assignee: 'x' });
  let models = [staged(3, 'model', 'references'), staged(4, 'model', 'modeling'), staged(5, 'model', 'motion_references'), staged(6, 'model', 'asset_plan')];
  const site = {
    site: 'http://site', slug: 'ws', comments: async () => [], stageOf: async () => ({}), issues: async () => [issue(1), issue(2)],
    analysisQueue: async () => [{ id: 'idea', stage: 'market', attempt: 0 }],
    staged: async (kind) => ({ model: models, build: [staged(7, 'build', 'analysis')] })[kind] ?? [],
  };
  const conf = { ...settings, maxParallel: 1, limitPerProject: true, maxPerProject: 1, limitRunsPerDay: true, maxRunsPerDay: 50, agents: { codex: {} },
    projects: { Farm: { id: 'p1', enabled: true, folder: '/farm', build: 'analysis' } }, paths: { Farm: [step('work', 'codex', 'Todo')] } };
  t.mock.method(store, 'loadSettings', () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' }));
  const r = runner();
  r.state.site = store.home(store.loadSettings());
  Object.assign(r, { site, mine: { codex: 'x' }, readWork: async () => {}, follow() {}, ready: () => true, settings: () => conf });
  t.mock.method(r, 'run', (s, project, job) => r.running.set(job.id, { ...job, projectId: 'p1', folder: '/farm' }));
  const ordinary = () => [...r.running.values()].filter((j) => !j.aside).map((j) => j.id);
  const aside = () => [...r.running.values()].filter((j) => j.aside).map((j) => j.id).sort();

  conf.paused = true;
  await r.tick();
  assert.equal(r.running.size, 0, 'a pause holds them too');
  const shown = r.queued().filter((j) => j.state === 'next').map((j) => j.id).sort();
  conf.paused = false;
  await r.tick();
  assert.equal(ordinary().length, 1, 'they leave the only place to an ordinary run');
  assert.deepEqual(aside(), ['DOM-3', 'DOM-5', 'DOM-6', 'DOM-7', 'idea']);
  assert.deepEqual([...r.running.keys()].sort(), shown, 'the queue shows what starts');

  models = [...models, staged(8, 'model', 'references')];
  await r.tick();
  assert.equal(aside().length, 5, 'there is an end to them');
  assert.ok(r.queued().every((j) => j.state !== 'next'));
  r.running.delete('idea');
  site.analysisQueue = async () => [];
  conf.maxRunsPerDay = 0;
  await r.tick();
  assert.equal(aside().length, 4, 'the daily limit holds them');
  conf.maxRunsPerDay = 50;
  await r.tick();
  assert.ok(aside().includes('DOM-8'));
  assert.equal(ordinary().length, 1);
});

// A CLI refused over its subscription's limit, as Claude Code prints it.
const refused = (until) => ({ bin: process.execPath, args: ['-e', `
  console.log(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: ${Math.round(until / 1000)} } }));
  console.log(JSON.stringify({ type: 'result', is_error: true, api_error_status: 429, api_error: 'usage_limit_reached', result: "You've hit your 5-hour limit" }));
  process.exitCode = 1;
`] });
const done = (result = 'Done') => ({ bin: process.execPath, args: ['-e', `console.log(JSON.stringify({ type: 'result', result: ${JSON.stringify(result)} }))`] });
// Two issues in Todo, which is Claude's; what each agent is started with goes to calls.
const limitedRunner = (t, agents) => {
  const store = require('../src/store');
  const { claude, codex } = require('../src/agents');
  const told = [];
  const calls = [];
  const site = {
    criteria, analysisQueue: async () => [], comments: async () => [], staged: async () => [], dropQuestion: async () => {},
    issues: async () => ['DOM-1', 'DOM-2'].map((identifier) => ({ ...model, identifier, state: { name: 'Todo' } })),
    assign: async (id, user) => told.push([id, user]), comment: async () => told.push('comment'),
  };
  const conf = { ...on(step('work', 'claude', 'Todo')), projects: { Farm: { enabled: true, folder: dir } }, agents, maxParallel: 1, limitRunsPerDay: true, maxRunsPerDay: 5 };
  const r = Object.assign(runner(), { site, mine: { claude: 'c', codex: 'x' }, ready: () => true, settings: () => conf,
    readWork: async () => {}, tracker: async (s, id) => ({ app: site, viewerId: { claude: 'c', codex: 'x' }[id] }), follow() {}, soon() {} });
  t.mock.method(store, 'loadSettings', () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' }));
  t.after(() => clearTimeout(r.pauseEnds));
  const answers = { claude: refused(Date.now() + 3_600_000), codex: done() };
  t.mock.method(claude, 'command', (o) => (calls.push(['claude', o]), answers.claude));
  t.mock.method(codex, 'command', (o) => (calls.push(['codex', o]), answers.codex));
  t.mock.method(codex, 'parser', () => claude.parser());
  const round = async () => {
    await r.tick();
    if (r.running.size) await once(r, 'idle');
  };
  return { r, site, told, calls, answers, round };
};

// A handler as the owner of the computer puts it into the app's folder.
const handler = (t, name, code) => {
  const folder = path.join(dir, 'integrations', name);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'index.js'), code);
  t.after(() => fs.rmSync(folder, { recursive: true }));
};

test('orders keep one extra place even when ordinary work fills the queue, respect pauses and wait for their handler', async t => {
  const { r, site } = limitedRunner(t, { claude: {}, codex: {} });
  const settings = r.settings();
  const dispatched = [];
  r.integrated = ['codex'];
  site.ws = async p => p;
  const order = (n, integration) => ({ id: `SHP-${n}`, job: `job-${n}`, project: 'Farm', title: `Order ${n}`, integration, minutes: 60 });
  site.request = async (_, url) => {
    assert.equal(url, '/orders');
    return { jobs: [order(1, 'absent'), order(2, '../shop'), order(3, 'shop'), order(4, 'shop')] };
  };
  handler(t, 'shop', 'exports.run = async () => ({ ok: true });');
  r.run = (s, project, issue) => r.running.set(issue.id, { ...issue, folder: dir });
  r.runOrder = (s, app, agent, job) => {
    dispatched.push([agent, job.id]);
    r.running.set(job.id, { ...job, folder: dir });
  };
  settings.pauses = [{ project: 'Farm', until: null }];
  await r.tick();
  assert.equal(r.running.size, 0);
  settings.pauses = [];
  r.integrated = [];
  await r.tick();
  assert.equal(r.running.size, 1);
  r.integrated = ['codex'];
  await r.tick();
  assert.match(r.snapshot().error, /No handler/);
  await r.tick();
  assert.equal(r.running.size, 2);
  assert.deepEqual(dispatched, [['codex', 'SHP-3']]);
});

test('an agent out of its limit waits for the reset: no comment, no used run, no failure, and then the same session', async (t) => {
  const { r, told, calls, answers, round } = limitedRunner(t, { claude: {}, codex: {} });
  const before = Date.now();
  await round();
  const { until, known } = r.state.limits.claude;
  assert.ok(known && Math.abs(until - before - 3_600_000) < 2000);
  assert.equal(r.state.runs, 0);
  assert.deepEqual([r.state.failed, r.state.givenUp], [{}, {}]);
  await round();
  await round();
  assert.equal(calls.length, 1, 'nothing starts until the reset, the next issue neither');
  assert.deepEqual(told, [['DOM-1', 'c']]);
  assert.deepEqual(r.queue.map((j) => [j.id, j.limitedUntil]), [['DOM-1', until], ['DOM-2', until]]);
  assert.deepEqual(r.queued().map((j) => j.state), ['agent_limit', 'agent_limit']);
  assert.deepEqual(r.snapshot().limits, { claude: { until, known } });

  r.state.limits.claude.until = Date.now() - 1;
  answers.claude = done();
  await round();
  assert.deepEqual(r.state.limits, {});
  assert.equal(calls[1][1].session, calls[0][1].session);
  assert.ok(calls[1][1].resume);
  assert.doesNotMatch(calls[1][1].prompt, /ended early|started this issue/);
  assert.equal(r.state.runs, 1);
});

// An agent whose image tool refuses: it tells the app with the command and would go on for long if the app did not end it.
const outOfPictures = (...args) => ({ bin: process.execPath, args: ['-e', `
  console.log(JSON.stringify({ type: 'system', subtype: 'init', session_id: 's' }));
  const { spawnSync } = require('child_process');
  spawnSync(process.execPath, [${JSON.stringify(path.join(__dirname, '../src/cli.js'))}, 'pictures-limit', ...${JSON.stringify(args)}], { stdio: 'ignore' });
  setTimeout(() => {}, 60000);
`] });

test('an agent out of pictures is ended, and nothing of its that draws starts until the reset', async (t) => {
  const { r, site, told, calls, answers, round } = limitedRunner(t, { claude: {}, codex: {} });
  const stage = (n, name, assignee = 'c') => ({ ...model, identifier: `DOM-${n}`, kind: 'model', stage: name, assignee });
  let stages = [stage(3, 'references'), stage(4, 'motion_references')];
  Object.assign(site, { issues: async () => [], staged: async (kind) => (kind === 'model' ? stages : []), stageOf: async (_, id) => ({ stageAt: 'moved on', id }) });
  const conf = r.settings();
  conf.maxRunsPerDay = 1; // the second one cannot start next to the first
  answers.claude = outOfPictures('--minutes', '212');
  const before = Date.now();
  await round();
  const { until, known, jobs } = r.state.pictures.claude;
  assert.ok(known && until - before >= 212 * 60_000 && until - before < 213 * 60_000);
  assert.deepEqual(jobs, ['DOM-3']);
  assert.deepEqual([r.state.runs, r.state.failed, r.state.videos, r.state.limits, told], [0, {}, {}, {}, []], 'neither done nor failed, and nobody is asked');

  conf.maxRunsPerDay = 50;
  answers.claude = done();
  stages = [...stages, stage(5, 'references'), stage(6, 'brief'), stage(7, 'references', 'x')];
  await round();
  await round();
  assert.deepEqual(calls.slice(1).map(([agent, o]) => [agent, o.prompt.match(/DOM-\d/)[0]]).sort(), [['claude', 'DOM-6'], ['codex', 'DOM-7']], 'the rest of its work and the drawing of others go on');
  assert.deepEqual(r.queued().map((j) => [j.id, j.state, j.limitedUntil]), ['DOM-3', 'DOM-4', 'DOM-5'].map((id) => [id, 'agent_limit', until]));
  assert.equal(r.snapshot().pictures.claude.until, until);

  r.state.pictures.claude.until = Date.now() - 1;
  await round();
  assert.deepEqual(r.state.pictures, {});
  const again = calls.slice(3).find(([, o]) => /DOM-3/.test(o.prompt))[1];
  assert.equal(again.session, calls[0][1].session);
  assert.ok(again.resume);
  assert.equal(calls.length, 6);
});

test('an issue that ran out of pictures waits with the drawing stages, and a later run without the time keeps the known one', async (t) => {
  const { r, calls, answers, round } = limitedRunner(t, { claude: {}, codex: {} });
  answers.claude = outOfPictures();
  await round();
  assert.equal(r.state.pictures.claude.known, false);
  assert.ok(Math.abs(r.state.pictures.claude.until - Date.now() - 3_600_000) < 5000);
  answers.claude = done();
  await round();
  assert.match(calls[1][1].prompt, /DOM-2/, 'an issue that has not asked for pictures starts');
  assert.deepEqual(r.queued().filter((j) => j.id === 'DOM-1').map((j) => j.state), ['agent_limit']);
  r.outOfPictures({ id: 'DOM-8', agent: 'claude' }, 30);
  const { until } = r.state.pictures.claude;
  r.outOfPictures({ id: 'DOM-9', agent: 'claude' }, 0);
  assert.deepEqual(r.state.pictures.claude, { until, known: true, jobs: ['DOM-1', 'DOM-8', 'DOM-9'] });
});

test('an unknown reset is tried again in an hour, and a start by hand does not wait', async (t) => {
  const { r, calls, answers, round } = limitedRunner(t, { claude: {}, codex: {} });
  answers.claude = refused(0);
  await round();
  assert.equal(r.state.limits.claude.known, false);
  assert.ok(Math.abs(r.state.limits.claude.until - Date.now() - 3_600_000) < 5000);
  r.refresh = async () => {};
  r.queue = [];
  await r.tick();
  answers.claude = done();
  await r.startNow('DOM-2');
  assert.deepEqual(r.state.limits, {});
  if (r.running.size) await once(r, 'idle');
  assert.match(calls[1][1].prompt, /DOM-2/);
});

test('the agent chosen to stand in does the issues meanwhile, and learns that one was begun', async (t) => {
  const { r, site, told, calls, round } = limitedRunner(t, { claude: { fallback: 'codex' }, codex: {} });
  const reply = { title: 'Pig', url: '', project: 'Farm', status: 'Todo', comments: [{ thread: 't', body: 'Why?', agent: 'claude' }] };
  await round();
  r.state.pending['DOM-3'] = reply;
  await r.tick();
  assert.deepEqual(r.queue.map((j) => [j.id, j.agent, Boolean(j.limitedUntil)]), [['DOM-3', 'claude', true], ['DOM-2', 'codex', false]], 'a reply waits for its agent');
  await once(r, 'idle');
  assert.deepEqual(calls.map(([agent]) => agent), ['claude', 'codex']);
  assert.match(calls[1][1].prompt, /^Claude started this issue before you/);
  assert.deepEqual(told, [['DOM-1', 'c'], ['DOM-1', 'x']]);
  assert.deepEqual(r.state.retry, {});
  site.issues = async () => [{ ...model, identifier: 'DOM-2', state: { name: 'Todo' } }];
  await round();
  assert.equal(calls[2][0], 'codex');
  assert.doesNotMatch(calls[2][1].prompt, /started this issue/);
  r.state.limits.codex = { until: Date.now() + 1000, known: true };
  await round();
  assert.equal(calls.length, 3, 'both are out: the issue waits for its own agent');
  assert.equal(r.queue.find((j) => j.id === 'DOM-2').agent, 'claude');
});

test('a stage of research refused over the limit does not count as an attempt and goes to an agent that has some left', async (t) => {
  const { r, site, calls, round } = limitedRunner(t, { claude: {}, codex: {} });
  const sent = [];
  Object.assign(site, { site: 'http://site', slug: 'ws', issues: async () => [],
    analysisQueue: async () => [{ id: 'a1', stage: 'strategy', attempt: 0 }],
    claimAnalysis: async () => ({ claim: 'x', brief: { type: 'site', idea: 'Bookings' }, sections: {} }),
    submitAnalysis: async (job, claim, section, later) => sent.push([section, later]) });
  await round();
  assert.deepEqual(sent, [[null, true]]);
  await round();
  assert.deepEqual(calls.map(([agent]) => agent), ['claude', 'codex']);
});

test('an agent checks how heavy an issue is, works on it in the same session, and a heavier one goes back to the queue', async () => {
  const store = require('../src/store');
  const { claude } = require('../src/agents');
  const original = { command: claude.command, local: store.loadSettings };
  const issue = { identifier: 'DOM-1', light: null, title: 'Pig', updatedAt: '2026-01-01T10:00:00Z', state: { name: 'Todo' }, project: { name: 'Farm' } };
  const shown = () => ({ ...issue, priority: 0, status: issue.state, labels: [], dueDate: null });
  const calls = [];
  const patched = [];
  const site = {
    criteria, analysisQueue: async () => [], comments: async () => [], staged: async () => [], dropQuestion: async () => {},
    issues: async () => [{ ...issue }], issue: async () => shown(), assign: async () => patched.push('assign'), usual: async () => patched.push((issue.light = false)),
    ws: async (url) => url,
    request: async (method, url, body) => {
      if (method === 'PATCH') patched.push((issue.light = body.light));
      return url ? { issue: shown() } : { viewer: {}, statuses: [], projects: [], members: [], labels: [] };
    },
  };
  const conf = { ...on(step('work', 'claude', 'Todo')), projects: { Farm: { id: 'p1', enabled: true, folder: dir } }, agents: { claude: {} }, maxParallel: 1, maxHeavy: 1 };
  const r = Object.assign(runner(), { site, mine: { claude: 'c' }, ready: () => true, settings: () => conf,
    readWork: async () => {}, tracker: async () => ({ app: site, viewerId: 'c' }), follow() {}, soon() {} });
  const lines = [];
  r.on('line', ({ line }) => lines.push(line));
  let script;
  const turn = async (...commands) => {
    script = commands.map((c) => `try { require('node:child_process').execSync(${JSON.stringify(c)}, { stdio: 'pipe', windowsHide: true }); } catch (e) { console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: String(e.stdout) + e.stderr }] } })); }`).join('\n');
    await r.tick();
    const [live] = r.running.values();
    await once(r, 'idle');
    return live;
  };
  try {
    store.loadSettings = () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' });
    claude.command = (options) => {
      calls.push(options);
      return { bin: process.execPath, args: ['-e', `${script}\nconsole.log(JSON.stringify({ type: 'result', result: '' }))`] };
    };
    const runs = r.state.runs;
    let live = await turn('domovoi update DOM-1 --light yes');
    assert.deepEqual([live.kind, live.light, patched, r.state.runs - runs], ['check', true, [true], 0], 'only the mark changes, and the daily limit does not');
    assert.match(calls[0].prompt, /Do not start the work yet/);

    live = await turn('domovoi heavy -- node -v', 'domovoi update DOM-1 --light no');
    assert.equal(live.kind, 'work');
    assert.deepEqual([calls[1].session, calls[1].resume], [calls[0].session, true]);
    assert.ok(lines.some((l) => l.includes('starts no heavy programs')), lines.join('\n'));
    assert.ok(!lines.some((l) => l.includes('▶ heavy')));
    assert.deepEqual(patched, [true, 'assign', false]);

    issue.state = { name: 'In Progress' }; // not read any more, as after a real start
    site.issues = async () => [];
    live = await turn();
    assert.deepEqual([live.kind, live.light], ['work', false], 'it goes on as a usual one');
    assert.deepEqual([calls.length, calls[2].session, calls[2].resume], [3, calls[0].session, true]);
    assert.deepEqual(r.state.retry, {}, 'and only once');
  } finally {
    claude.command = original.command;
    store.loadSettings = original.local;
  }
});

test('a resumed codex thread counts only what it has used since its last run', async (t) => {
  const store = require('../src/store');
  const { codex } = require('../src/agents');
  const original = { command: codex.command, append: store.appendRun };
  t.after(() => { codex.command = original.command; store.appendRun = original.append; });
  const records = [];
  store.appendRun = (record) => records.push(record);
  const site = { assign: async () => {}, dropQuestion: async () => {} };
  const conf = { ...settings, projects: { Farm: { id: 'p1', enabled: true, folder: dir } }, maxHeavy: 1 };
  const r = Object.assign(runner(), { settings: () => conf, tracker: async () => ({ app: site, viewerId: 'x' }), soon() {} });
  let events;
  codex.command = () => ({ bin: process.execPath, args: ['-e', events.map((e) => `console.log(JSON.stringify(${JSON.stringify(e)}));`).join('')] });
  const turn = async (...usage) => {
    events = [{ type: 'thread.started', thread_id: 't1' }, ...usage.map(([input_tokens, cached_input_tokens, output_tokens]) => ({ type: 'turn.completed', usage: { input_tokens, cached_input_tokens, output_tokens } }))];
    await r.run(conf, 'Farm', { id: 'DOM-7', title: 'Pig', url: '', agent: 'codex', kind: 'work', template: 'work', vars: { id: 'DOM-7' }, blockedBy: [] });
    const { tokens, input, cached, output, waitedMs } = records.at(-1);
    return [tokens, input, cached, output, waitedMs];
  };
  assert.deepEqual(await turn([100, 80, 5]), [105, 20, 80, 5, 0]);
  assert.deepEqual(await turn([250, 200, 9]), [154, 30, 120, 4, 0]);
  assert.deepEqual(await turn(), [0, 0, 0, 0, 0], 'cut short: nothing is told');
  assert.deepEqual(await turn([260, 205, 10]), [11, 5, 5, 1, 0]);
  delete r.state.totals.t1; // a thread of an app that did not keep them
  assert.deepEqual(await turn([300, 240, 12]), [0, 0, 0, 0, 0], 'what is of earlier runs is not known');
  assert.deepEqual(await turn([310, 245, 13]), [11, 5, 5, 1, 0]);
});

test('a run told to wrap up is cut short and goes on in the same session, as one run', async (t) => {
  const store = require('../src/store');
  const { claude } = require('../src/agents');
  const original = { command: claude.command, append: store.appendRun };
  t.after(() => { claude.command = original.command; store.appendRun = original.append; });
  const records = [];
  store.appendRun = (record) => records.push(record);
  const site = { assign: async () => {}, dropQuestion: async () => {} };
  const conf = { ...settings, projects: { Farm: { id: 'p1', enabled: true, folder: dir } }, maxHeavy: 1 };
  const r = Object.assign(runner(), { settings: () => conf, tracker: async () => ({ app: site, viewerId: 'c' }), soon() {} });
  const job = { id: 'DOM-1', title: 'Pig', url: '', agent: 'claude', kind: 'work', template: 'work', vars: { id: 'DOM-1' }, blockedBy: [] };
  const event = (e) => `console.log(JSON.stringify(${JSON.stringify(e)}));`;
  const says = event({ type: 'assistant', message: { id: 'm', content: [{ type: 'text', text: 'working' }], usage: { input_tokens: 5 } } });
  const ends = event({ type: 'result', result: '', usage: { input_tokens: 5, output_tokens: 1 } });
  const calls = [];
  const states = [];
  claude.command = (options) => {
    calls.push(options);
    const first = calls.length === 1;
    return { bin: process.execPath, args: ['-e', first ? `${says} setInterval(() => {}, 1000);` : `${says} ${ends}`] };
  };
  const runs = r.state.runs;
  const ready = new Promise((resolve) => r.on('status', () => {
    const live = r.running.get('DOM-1');
    states.push(live?.wrapUp);
    if (live?.wrapUp === 'ready') resolve();
  }));
  const run = r.run(conf, 'Farm', job);
  r.wrapUp('DOM-1'); // nothing to go on from yet
  await ready;
  r.heavy.take('DOM-1', { token: 'a', program: 'blender' });
  r.wrapUp('DOM-1');
  r.wrapUp('DOM-1');
  await run;
  assert.equal(calls.length, 2);
  assert.deepEqual([calls[1].session, calls[1].resume], [calls[0].session, true]);
  assert.match(calls[1].prompt, /wrap it up/);
  assert.deepEqual(r.heavy.list, [], 'the programs of the first turn hold no place');
  assert.deepEqual(records.map((x) => [x.issue, x.ok, x.tokens]), [['DOM-1', true, 11]], 'the tokens of both turns');
  assert.equal(r.state.runs - runs, 1);
  assert.deepEqual([r.state.failed, r.state.retry], [{}, {}]);
  assert.equal(states.filter((s) => s === 'asked').length, 1);

  // A stop ends it for good, even right after.
  calls.length = 0;
  const again = r.run(conf, 'Farm', job);
  await new Promise((resolve) => r.on('status', () => r.running.get('DOM-1')?.wrapUp === 'ready' && resolve()));
  r.wrapUp('DOM-1');
  r.stop('DOM-1', 'project changed');
  await again;
  assert.equal(calls.length, 1);
  assert.equal(records[1].ok, false);
});

test('a stopped agent takes along the commands it started in sessions of their own', { skip: process.platform === 'win32' }, async (t) => {
  const { spawn } = require('node:child_process');
  const child = spawn(process.execPath, ['-e', `const c = require('node:child_process').spawn('sleep', ['30'], { detached: true }); console.log(c.pid); setInterval(() => {}, 1000)`], { detached: true });
  const pid = Number(String((await once(child.stdout, 'data'))[0]));
  t.after(() => { try { process.kill(pid, 'SIGKILL'); } catch {} });
  runner().kill(child);
  await once(child, 'close');
  for (let i = 0; i < 50; i++) {
    try { process.kill(pid, 0); } catch { return; }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail('the command goes on');
});

test('a check that says nothing makes the issue a usual one, and one started by hand goes on to the work', async () => {
  const store = require('../src/store');
  const { claude } = require('../src/agents');
  const original = { command: claude.command, local: store.loadSettings };
  const issue = { identifier: 'DOM-1', light: null, title: 'Pig', updatedAt: '2026-01-01T10:00:00Z', state: { name: 'Todo' }, project: { name: 'Farm' } };
  const site = {
    criteria, analysisQueue: async () => [], comments: async () => [], staged: async () => [], dropQuestion: async () => {}, assign: async () => {},
    issues: async () => [{ ...issue }], issue: async () => issue, usual: async () => (issue.light = false),
  };
  const conf = { ...on(step('work', 'claude', 'Todo')), projects: { Farm: { id: 'p1', enabled: true, folder: dir } }, agents: { claude: {} }, maxParallel: 1, paused: true };
  const r = Object.assign(runner(), { site, mine: { claude: 'c' }, ready: () => true, settings: () => conf,
    readWork: async () => {}, tracker: async () => ({ app: site, viewerId: 'c' }), follow() {}, soon() {} });
  const kinds = [];
  try {
    store.loadSettings = () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' });
    claude.command = (options) => {
      kinds.push([options.resume, r.running.get('DOM-1').kind]);
      return { bin: process.execPath, args: ['-e', kinds.length === 1 ? 'process.exit(1)' : `console.log(JSON.stringify({ type: 'result', result: '' }))`] };
    };
    await r.startNow('DOM-1');
    await once(r, 'idle');
    await once(r, 'idle');
    assert.equal(issue.light, false);
    assert.deepEqual(kinds, [[false, 'check'], [false, 'work']], 'the failed check leaves no session to resume');
    assert.deepEqual(r.state.retry, {});
  } finally {
    clearTimeout(r.timer);
    claude.command = original.command;
    store.loadSettings = original.local;
  }
});

test('a measurement waits for the runs before it, has the computer to itself and tells the owner when nothing was handed in', async () => {
  const store = require('../src/store');
  const local = store.loadSettings;
  const r = runner();
  const project = { id: 'p1', enabled: true, folder: '/farm' };
  const issue = (identifier, extra) => ({ identifier, title: identifier, updatedAt: '2026-01-01T10:00:00Z', state: { name: 'Codex' }, project: { name: 'Farm' }, light: true, blockedBy: [], ...extra });
  let issues = [issue('DOM-1'), issue('DOM-2', { measure: true, assignee: 'x', light: null })];
  const site = { analysisQueue: async () => [], comments: async () => [], stageOf: async () => ({}), issues: async () => issues, staged: async () => [] };
  const live = { id: 'DOM-9', kind: 'work', project: 'Farm', projectId: 'p1', folder: '/farm', started: Date.now() };
  r.running.set(live.id, live);
  const started = [];
  const states = () => r.queued().map((j) => [j.id, j.kind, j.state]);
  try {
    store.loadSettings = () => ({ account: { workspace: { slug: 'ws' } }, site: 'http://site' });
    r.state.site = store.home(store.loadSettings());
    Object.assign(r, { site, mine: { codex: 'x' }, readWork: async () => {}, follow: () => {}, ready: () => true,
      run(s, name, job) {
        started.push(job.id);
        r.queue = r.queue.filter((j) => j !== job);
        r.running.set(job.id, { ...live, ...job });
      },
      settings: () => ({ ...settings, maxParallel: 5, agents: { codex: {} }, projects: { Farm: project }, paths: { Farm: [step('work', 'codex', 'Codex')] } }) });
    await r.tick();
    assert.deepEqual(started, [], 'nothing joins the run that is going on');
    assert.deepEqual(states().sort(), [['DOM-1', 'work', 'waits'], ['DOM-2', 'measure', 'waits']]);
    r.running.delete(live.id);
    assert.deepEqual(states().sort(), [['DOM-1', 'work', 'waits'], ['DOM-2', 'measure', 'next']]);
    await r.tick();
    assert.deepEqual(started, ['DOM-2'], 'it goes before the others');
    await r.tick();
    r.refresh = async () => {};
    await r.startNow('DOM-1');
    assert.deepEqual(started, ['DOM-2'], 'and alone, also when another one is started by hand');
    r.running.delete('DOM-2');
    issues = [issues[0]];
    await r.tick();
    assert.deepEqual(started, ['DOM-2', 'DOM-1']);
    // One that waits for an answer or is paused holds nobody back.
    r.running.clear();
    issues = [issue('DOM-1'), issue('DOM-2', { measure: true, assignee: 'x', asks: true })];
    await r.tick();
    assert.deepEqual(started, ['DOM-2', 'DOM-1', 'DOM-1']);
  } finally {
    store.loadSettings = local;
  }
  assert.match(r.task({ kind: 'measure', template: 'measure', vars: { id: 'DOM-2', title: 'Measure', project: 'Farm' } }), /domovoi measure-submit DOM-2 --file -/);
  const notes = [];
  let now = { status: { name: 'Codex' }, questionId: null };
  r.tracker = async () => ({ app: { issue: async () => now, comment: async (id, body, question) => void notes.push([id, question]) } });
  const job = { id: 'DOM-2', agent: 'codex', from: 'Codex' };
  await r.measured({}, job, () => {});
  now = { status: { name: 'Done' }, questionId: null };
  await r.measured({}, job, () => {});
  assert.deepEqual(notes, [['DOM-2', true]]);
});

test('a measurement goes to the site as the agent wrote it', async () => {
  const { runCommand } = require('../src/commands');
  const sent = [];
  const site = { ws: async (url) => url, request: async (method, url, body) => void sent.push([method, url, body]) ?? { done: false, search: [] } };
  const run = (args, input) => runCommand(site, args, input === undefined ? undefined : JSON.stringify(input), [], null);
  const result = { commit: { sha: 'a'.repeat(40), subject: 'Fix' }, values: { lcp: [1] }, skipped: {} };
  await run(['measure', 'DOM-2']);
  assert.match(await run(['measure-submit', 'DOM-2'], result), /"done": false/);
  await run(['measure-culprits', 'DOM-2'], [{ metric: 'lcp', note: 'None' }]);
  assert.deepEqual(sent, [
    ['GET', '/issues/DOM-2/measurement', undefined],
    ['POST', '/issues/DOM-2/measurement', result],
    ['POST', '/issues/DOM-2/measurement/culprits', { culprits: [{ metric: 'lcp', note: 'None' }] }],
  ]);
  await assert.rejects(runCommand(site, ['measure-submit', 'DOM-2'], 'lcp: 1', [], null), /has to be JSON/);
});

// One order through its handler: what the site was told, and what stays on the computer.
const orderRun = async (t, code, during = () => {}) => {
  const store = require('../src/store');
  const integrations = require('../src/integrations');
  const r = runner();
  r.soon = () => {};
  const name = `shop-${Math.random().toString(36).slice(2)}`;
  handler(t, name, code);
  const id = 'SHP-251';
  fs.rmSync(store.logFile('codex', id), { force: true });
  const comments = [], finished = [];
  const app = {
    issueUrl: () => 'https://site.test', ws: async url => url,
    request: async (_, url, body) => {
      if (url === '/orders/one/claim') return { secret: 'SECRET', lease: 'LEASE', origin: 'https://shop.example' };
      assert.equal(url, '/orders/one/finish');
      finished.push(body);
    },
    comment: async (_, body) => { comments.push(body); return 'comment-id'; },
  };
  const limits = [];
  r.limit = async (_, agent, until) => limits.push([agent, until]);
  t.mock.method(console, 'error', () => {});
  during(r, id);
  await r.runOrder({ ...settings, projects: { Farm: { id: 'project' } } }, app, 'codex',
    { id, job: 'one', project: 'Farm', title: 'Order 1', integration: name, minutes: 60 }, integrations.find(name));
  const log = fs.readFileSync(store.logFile('codex', id), 'utf8');
  assert.doesNotMatch(JSON.stringify([log, comments]), /SECRET|LEASE|PRIVATE/);
  assert.equal(r.running.size, 0);
  return { r, log, comments, finished, limits, run: store.readRuns().at(-1) };
};

test('a handler gets the order and its credential, and the finished order goes to the site with its tokens', async t => {
  const { log, comments, finished, run } = await orderRun(t, `
    const fs = require('node:fs');
    exports.run = async (order) => {
      if (order.secret !== 'SECRET' || order.origin !== 'https://shop.example' || order.job !== 'one' || order.agent.id !== 'codex') throw new Error();
      fs.writeFileSync(order.folder + '/input', '');
      order.step('Making it');
      order.spend(3);
      return { ok: order.spend(4) === 7 };
    };`);
  assert.deepEqual(finished, [{ lease: 'LEASE', ok: true, tokens: 7 }]);
  assert.deepEqual(comments, []);
  assert.match(log, /Making it/);
  assert.deepEqual([run.ok, run.tokens], [true, 7]);
});

test('a refused order is closed with its reason, one put off or broken stays open', async t => {
  const refused = await orderRun(t, "exports.run = async () => ({ ok: false, note: 'no paint left' });");
  assert.equal(refused.finished[0].ok, false);
  assert.match(refused.comments[0], /no paint left/);
  assert.equal(refused.run.commentId, 'comment-id');
  const later = await orderRun(t, "exports.run = async () => ({ ok: false, again: true, note: 'the limit', limit: { until: 5 } });");
  assert.deepEqual([later.finished, later.limits], [[], [['codex', 5]]]);
  const broken = await orderRun(t, "exports.run = async (o) => { o.step('Reading'); throw new TypeError('PRIVATE ' + o.secret); };");
  assert.deepEqual(broken.finished, []);
  assert.match(broken.comments[0], /Reading.*TypeError/);
});

test('stopping an order ends the process of its agent', { skip: process.platform === 'win32' }, async t => {
  const { finished, comments } = await orderRun(t, `
    exports.run = async ({ agent, step }) => {
      step('Working');
      const child = agent.spawn(['-e', 'setTimeout(() => {}, 60000)']);
      await new Promise((done) => child.once('close', done).once('error', () => {}));
      return { ok: false };
    };`, (r, id) => {
    r.bin = () => process.execPath;
    const wait = setInterval(() => {
      if (!r.running.get(id)?.child) return;
      clearInterval(wait);
      r.stop(id);
    }, 5);
  });
  assert.equal(finished[0].ok, false);
  assert.match(comments[0], /Working — the run was stopped/);
});

test('each stage of an article is a conversation of its own next to other work, and only some of them see the web', () => {
  const r = runner();
  const stages = ['research', 'plan', 'writing', 'check', 'pictures', 'localization'];
  const jobs = stages.map((stage) => r.projectJobs(settings, ['claude'], 'Farm', [], [{ ...model, kind: 'article', stage, pictures: ['drawn', 'found'], agent: 'claude' }])[0]);
  assert.deepEqual(jobs.map((j) => [j.template, j.apart, j.aside, j.web, j.draws]), stages.map((s) => [`article-${s}`, s, true, ['research', 'check', 'pictures', 'localization'].includes(s), s === 'pictures']));
  const [finds] = r.projectJobs(settings, ['claude'], 'Farm', [], [{ ...model, kind: 'article', stage: 'pictures', pictures: ['found'], agent: 'claude' }]);
  assert.equal(finds.draws, false, 'nothing is drawn for found pictures');
  for (const job of jobs) assert.match(r.task(job), /domovoi article DOM-1/);
  // A comment is answered with the web only where the stage has it, whoever answers.
  for (const [stage, web] of [['research', true], ['review', false]]) {
    r.state.pending['DOM-1'] = { title: 'Pig', project: 'Farm', comments: [{ thread: 't', body: 'Hi', agent: 'claude', at: '' }], article: { agent: 'codex', stage, stageAt: model.stageAt } };
    const [reply] = r.projectJobs(settings, ['claude'], 'Farm', [], []);
    assert.deepEqual([reply.template, reply.staged, reply.apart, reply.web, reply.place], ['article-comment', 'article', stage, web, undefined]);
  }
});
