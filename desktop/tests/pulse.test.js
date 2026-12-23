const assert = require('node:assert/strict');
const { test } = require('node:test');
const { point, recorder } = require('../src/pulse');

const reading = { cpu: { percent: 40, cores: 8 }, memory: { total: 100, used: 50.4, swap: null }, gpu: null };
const heavy = { running: [{ run: 'DOM-1', program: 'blender' }], waiting: [{ run: 'DOM-2', program: 'unity' }] };

test('a point holds percents of a whole minute and the programs that run', () => {
  assert.deepEqual(point(reading, heavy, Date.parse('2026-12-20T10:00:59Z')), {
    at: '2026-12-20T10:00:00.000Z', cpu: 40, memory: 50, gpu: null, programs: [{ job: 'DOM-1', program: 'blender' }],
  });
});

test('points go by five, wait while the site is away and stay out of another workspace', async () => {
  const sent = [];
  let away = true;
  const site = { pulse: async (points) => { if (away) throw new Error('away'); sent.push(points.length); } };
  const runner = { site: null, state: { site: 'a' }, heavy: { snapshot: () => heavy } };
  const record = recorder(runner, async () => reading);
  await record();
  runner.site = site;
  for (let i = 0; i < 6; i++) await record();
  away = false;
  await record();
  assert.deepEqual(sent, [7]);
  for (let i = 0; i < 4; i++) await record();
  runner.state.site = 'b';
  for (let i = 0; i < 5; i++) await record();
  assert.deepEqual(sent, [7, 5]);
});
