const assert = require('node:assert/strict');
const { test } = require('node:test');
const pauses = require('../src/pauses');

const workspace = { projects: [{ id: 'p1', name: 'Farm' }, { id: 'p2', name: 'Shop' }] };
const at = '2026-12-18T10:00:00Z';
const pause = (extra) => ({ id: 'x', projectId: null, work: null, issue: null, stop: false, until: null, createdAt: at, ...extra });
const job = (id, extra) => ({ id, kind: 'work', project: 'Farm', ...extra });
const assets = new Set(['DOM-5']);

test('a pause covers its project, its kind of work or its issue, and nothing else', () => {
  const [project, kind, issue] = pauses.resolve([pause({ projectId: 'p2' }), pause({ work: 'assets' }), pause({ issue: { identifier: 'DOM-9' } })], workspace);
  assert.equal(project.project, 'Shop');
  assert.equal(project.at, Date.parse(at));
  const covered = (list, j) => Boolean(pauses.covering(list, j, assets));
  assert.ok(covered([project], job('DOM-1', { project: 'Shop' })));
  assert.ok(!covered([project], job('DOM-1')));
  assert.ok(covered([kind], job('DOM-5#2', { kind: 'model', staged: 'model' })), 'a part of an asset');
  assert.ok(!covered([kind], job('DOM-6', { kind: 'model', staged: 'model' })), 'a model of its own');
  assert.ok(covered([issue], job('DOM-9#e1', { kind: 'evaluation' })), 'an evaluation of the issue');
  assert.ok(!covered([issue], job('DOM-90')));
  assert.ok(covered(pauses.resolve([pause()], workspace), { id: 'a1', kind: 'analysis', project: '' }), 'everything');
});

test('every job is one kind of work', () => {
  const kinds = [
    [job('DOM-1'), 'issues'],
    [job('DOM-1', { kind: 'comment' }), 'issues'],
    [job('DOM-2', { kind: 'video', staged: 'video' }), 'videos'],
    [job('DOM-2#e1', { kind: 'evaluation', staged: 'video' }), 'videos'],
    [job('DOM-3', { kind: 'comment', staged: 'build' }), 'builds'],
    [job('DOM-5', { kind: 'model', staged: 'model' }), 'assets'],
    [job('DOM-6', { kind: 'model', staged: 'model' }), 'models'],
    [{ id: 'a1', kind: 'analysis', project: '' }, 'analyses'],
  ];
  for (const [j, work] of kinds) assert.equal(pauses.workOf(j, assets), work, j.id);
});

test('models of a set or a build, and the set itself, are assets', () => {
  const v = (identifier, extra) => ({ kind: 'model', identifier, ...extra });
  assert.deepEqual(pauses.assetsOf([v('DOM-1', { isSet: true }), v('DOM-2', { inSet: true }), v('DOM-3', { automatic: true }), v('DOM-4'), { kind: 'video', identifier: 'DOM-7', automatic: true }]), ['DOM-1', 'DOM-2', 'DOM-3']);
});

test('a pause past its end covers nothing, and the next end is when to look again', () => {
  const now = Date.parse(at);
  const list = pauses.resolve([pause({ until: '2026-12-18T11:00:00Z' }), pause({ work: 'videos', until: '2026-12-18T10:30:00Z' })], workspace);
  assert.ok(pauses.covering(list, job('DOM-1'), assets, now));
  assert.equal(pauses.covering(list, job('DOM-1'), assets, Date.parse('2026-12-18T11:00:00Z')), undefined);
  assert.equal(pauses.untilNextEnd(list, now), 30 * 60_000);
  assert.equal(pauses.untilNextEnd(pauses.resolve([pause()], workspace), now), null);
  assert.equal(pauses.untilNextEnd(pauses.resolve([pause({ until: '2027-01-17T10:00:00Z' })], workspace), now), 2 ** 31 - 1);
});
