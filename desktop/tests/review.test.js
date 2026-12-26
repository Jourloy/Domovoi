const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');

// The runner keeps its files in Electron's folder: here it is a temporary one.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-review-'));
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? { app: { getPath: () => dir, getVersion: () => '0.0.0' }, safeStorage: {} } : load(name, ...rest));
const { Runner } = require('../src/runner');
const evaluations = require('../src/evaluations');
const work = require('../src/work');
const criteria = require('../../backend/src/criteria.json');
after(() => fs.rmSync(dir, { recursive: true }));

const runner = () => Object.assign(new Runner(path.join(__dirname, '../prompts')), { site: { criteria }, save() {}, report() {} });
const step = (kind, agent, from, to) => ({ kind, agent, from, to, members: [], progress: '', progressId: null });
const steps = [step('work', 'claude', 'Claude', 'In Review'), step('work', 'codex', 'Codex', 'In Review'), step('review', 'codex', 'In Review', 'Done')];
const settings = { agents: { claude: {}, codex: {} }, paths: { Site: steps } };
const task = { identifier: 'DOM-1', title: 'Landing', kind: 'task', updatedAt: '2026-01-01T10:00:00Z', state: { name: 'In Review' }, project: { name: 'Site' }, assignee: 'c' };

test('the evaluator plans its own criteria for a task in the review status, then scores each apart', () => {
  const r = runner();
  const jobs = (issue, s = settings, agents = ['claude', 'codex']) => r.projectJobs(s, agents, 'Site', [issue], []);
  const [plan, ...rest] = jobs(task);
  assert.equal(rest.length, 0, 'no work job for the issue under review');
  assert.equal(plan.agent, 'codex');
  assert.equal(plan.template, 'evaluate-plan');
  assert.equal(plan.staged, undefined);
  assert.match(r.task(plan), /domovoi issue DOM-1/);
  assert.match(r.task(plan), /Evaluate only what this issue asked for/);
  const round = r.state.evaluations['DOM-1'];
  assert.equal(round.kind, 'review');
  evaluations.record(round, plan, JSON.stringify([
    { name: 'Hero', check: 'The first screen says what it is' },
    { name: 'Form', check: 'A request reaches the API' },
    { name: 'Mobile', check: 'Nothing overflows at 375 px' },
  ]));
  const list = jobs(task);
  assert.deepEqual(list.map((j) => j.vars.name), ['Hero', 'Form', 'Mobile']);
  assert.ok(list.every((j) => j.template === 'evaluate' && r.task(j).includes('Evaluate only what this issue asked for')));
  assert.ok(!r.task(list[0]).includes('A request reaches the API'), 'each criterion apart');

  // Not an ordinary task, waiting for a person, no evaluator here or none set: nothing to score.
  assert.deepEqual(jobs({ ...task, identifier: 'DOM-2', kind: 'video' }).filter((j) => j.kind === 'evaluation'), []);
  assert.deepEqual(jobs({ ...task, identifier: 'DOM-3', asks: true }), []);
  assert.deepEqual(jobs({ ...task, identifier: 'DOM-4' }, settings, ['claude']), []);
  assert.deepEqual(jobs({ ...task, identifier: 'DOM-5' }, { ...settings, paths: { Site: steps.slice(0, 2) } }), []);
  assert.deepEqual(jobs({ ...task, identifier: 'DOM-6' }, { ...settings, paths: { Other: steps } }), [], 'another project reviews');
});

test('each agent takes issues from its own status, on an older site from the common one', () => {
  const workspace = { statuses: ['Todo', 'Claude', 'Codex', 'In Review'].map((name) => ({ id: name, name })), projects: [] };
  const mine = { claude: 'u1', codex: 'u2' };
  const agents = Object.values(mine).map((id) => ({ id, enabled: true, model: '', effort: '', mode: '' }));
  const step = (statusId, agentId) => ({ kind: 'work', who: 'performer', statusId, agentId, progressId: null, toId: 'In Review' });
  const from = (...path) => Object.values(work.resolve({ agents, projects: [], path }, workspace, mine).agents).map((a) => a.workStatus);
  assert.deepEqual(from(step('Claude', 'u1'), step('Codex', 'u2')), ['Claude', 'Codex']);
  assert.deepEqual(from(step('Todo', null)), ['Todo', 'Todo']);
});

test('the site names the evaluator and its status in the path, an older site none', () => {
  const workspace = { statuses: [{ id: 's1', name: 'In Review' }, { id: 's2', name: 'Done' }], projects: [{ id: 'p', name: 'Site' }] };
  const automation = { agents: [], projects: [] };
  const mine = { codex: 'u2' };
  assert.deepEqual(work.resolve(automation, workspace, mine).paths, { Site: [] });
  const path = [{ kind: 'review', statusId: 's1', agentId: 'u2', memberIds: [], progressId: null, toId: 's2', returnId: 's1', agentBack: true }];
  const [review] = work.resolve({ ...automation, path }, workspace, mine).paths.Site;
  assert.deepEqual([review.kind, review.agent, review.from], ['review', 'codex', 'In Review']);
});

test('the first settings of a new workspace end the path with an evaluator', () => {
  const statuses = ['Backlog', 'Todo', 'In Progress', 'In Review', 'Done'].map((name, i) => ({ id: `s${i}`, name, type: i === 4 ? 'completed' : 'started' }));
  const local = { agents: { claude: {}, codex: {} }, projects: {} };
  const first = work.initial(local, { statuses, projects: [] }, { claude: 'u1', codex: 'u2' });
  assert.deepEqual(first.groom, { agentId: 'u1', fromId: 's0', toId: 's1' });
  assert.deepEqual(first.review, { agentId: 'u1', statusId: 's3', toId: 's4', returnId: 's1' });
  assert.equal(first.afterTestingId, 's3');
  // The lead writes issues up, whoever an issue is for does it. A site before the team takes the agent named with them.
  assert.equal(first.leadId, 'u1');
  assert.deepEqual(first.path.map((x) => [x.kind, x.who, x.agentId, x.statusId, x.toId, x.progressId ?? x.returnId]),
    [['groom', 'lead', 'u1', 's0', 's1', undefined], ['work', 'performer', 'u1', 's1', 's3', 's2'], ['review', 'checker', 'u1', 's3', 's4', 's1']]);
  assert.equal(work.initial({ ...local, afterTesting: 'Done' }, { statuses, projects: [] }, { claude: 'u1' }).path, undefined, 'an older version has its own');
  const bare = work.initial(local, { statuses: statuses.filter((s) => s.name !== 'In Review'), projects: [] }, { codex: 'u2' });
  assert.equal(bare.review.agentId, null, 'without a review status nobody evaluates');
});
