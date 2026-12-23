const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Capacity, most, room } = require('../src/capacity');
const { Heavy } = require('../src/heavy');

const GB = 1024 ** 3;
const mac = { cores: 14, total: 36 * GB };
const idle = { memory: 8 * GB, cores: 1, gpu: 10 };

test('the hardware sets the most slots: 4 cores and 6 GB for each, with 4 GB left to the system', () => {
  assert.deepEqual([[8, 8], [8, 16], [14, 36], [16, 128], [32, 64], [2, 4]].map(([cores, gb]) => most(cores, gb * GB)), [1, 2, 3, 4, 8, 1]);
});

test('what other programs take is counted off, by whatever is shortest, and one slot always stays', () => {
  const at = (others) => room({ ...mac, others: { ...idle, ...others } });
  assert.deepEqual(at({}), { slots: 3, shortOf: null });
  assert.deepEqual(at({ memory: 20 * GB }), { slots: 3, shortOf: null });
  assert.deepEqual(at({ memory: 26 * GB }), { slots: 2, shortOf: 'memory' }, '10 GB left');
  assert.deepEqual(at({ memory: 35 * GB }), { slots: 1, shortOf: 'memory' });
  assert.deepEqual(at({ cores: 5.5 }), { slots: 3, shortOf: null });
  assert.deepEqual(at({ cores: 7 }), { slots: 2, shortOf: 'cpu' });
  assert.deepEqual(at({ gpu: 40 }), { slots: 3, shortOf: null }, 'a desktop with a video');
  assert.deepEqual(at({ gpu: 60 }), { slots: 2, shortOf: 'gpu' });
  assert.deepEqual(at({ gpu: 95 }), { slots: 1, shortOf: 'gpu' }, 'a game');
  assert.deepEqual(at({ gpu: null }), { slots: 3, shortOf: null }, 'no word of the card');
});

// A computer whose readings the test sets; each look() comes 15 seconds after the last one.
function computer() {
  const clock = { t: 0 };
  const now = { processes: [], used: 8 * GB, gpu: { percent: 10 }, times: new Map() };
  const c = new Capacity({ processes: async () => now.processes, memory: async () => ({ used: now.used }), gpu: async () => now.gpu, gpuTimes: async () => now.times }, () => clock.t, mac);
  const look = async (times = 1, roots = {}) => {
    for (; times; times--) {
      clock.t += 15_000;
      await c.look(new Map(Object.entries(roots)));
    }
    return c.slots;
  };
  return { c, now, look };
}

test('slots go after half a minute without room and come back after two minutes with it', async () => {
  const { c, now, look } = computer();
  assert.equal(c.slots, 1, 'nothing is known yet');
  assert.equal(await look(), 3);
  now.used = 30 * GB;
  assert.equal(await look(), 3, 'a moment changes nothing');
  assert.equal(await look(), 1);
  assert.equal(c.shortOf, 'memory');
  now.used = 8 * GB;
  assert.equal(await look(7), 1);
  assert.equal(await look(), 3);
  assert.equal(c.shortOf, null);
});

test('our heavy programs take no slots away, and those that load the computer for more than one are known', async () => {
  const { c, now, look } = computer();
  // The agent, its shell and Blender under it; a browser and a compiler of somebody else.
  const processes = (cpu) => [
    { pid: 10, parent: 1, memory: GB, cpu: 0, age: 60_000 },
    { pid: 11, parent: 10, memory: 0, cpu: 0, age: 60_000 },
    { pid: 12, parent: 11, memory: 13 * GB, cpu, age: 60_000 },
    { pid: 20, parent: 1, memory: GB, cpu: 0, age: 60_000 },
  ];
  Object.assign(now, { used: 24 * GB, gpu: { percent: 90 }, times: new Map([[12, 0], [20, 0]]), processes: processes(0) });
  await look(1, { 'DOM-1': 10 });
  Object.assign(now, { times: new Map([[12, 80], [20, 20]]), processes: processes(15_000) });
  assert.equal(await look(1, { 'DOM-1': 10 }), 3);
  assert.equal(Math.round(c.gpu), 18, 'the card is mostly busy with Blender');
  assert.equal(c.taken('DOM-1'), 2, '14 GB');
  assert.equal(c.taken('DOM-2'), 0);
  now.times = new Map();
  await look(1, { 'DOM-1': 10 });
  assert.equal(Math.round(c.gpu), 18, 'not told by process: as it was');
});

test('the processor is counted by the time processes spent since the last reading, short ones by their own life', async () => {
  const { c, now, look } = computer();
  const busy = (pid, cpu, age) => ({ pid, parent: 1, memory: 0, cpu, age });
  now.processes = [busy(5, 1e9, 1e10)];
  await look();
  now.processes = [busy(5, 1e9 + 15_000 * 4, 1e10), busy(6, 4_000, 2_000), busy(7, 3_000, 1_000)];
  assert.equal(await look(), 3);
  now.processes = [busy(5, 1e9 + 30_000 * 4, 1e10), busy(8, 4_000, 2_000), busy(9, 3_000, 1_000)];
  assert.equal(await look(), 2, '4 cores, 2 and 3 more: 9 of 14');
  assert.equal(c.shortOf, 'cpu');
});

test('a run that loads the computer for more than it asked for holds the next one back', () => {
  const auto = { slots: 3, most: 3, shortOf: null, load: 0, taken: (run) => (run === 'DOM-1' ? auto.load : 0), settled: () => Infinity };
  const q = new Heavy(() => 1, () => 0, () => 60, () => auto);
  const ask = (token, slots) => ({ token, program: 'blender', slots });
  assert.ok(q.take('DOM-1', ask('a')).granted);
  auto.load = 3;
  assert.equal(q.take('DOM-2', ask('b')).granted, false, 'it has grown over the whole computer');
  assert.deepEqual(q.snapshot().running.map((e) => e.places), [[0, 1, 2]]);
  auto.load = 2;
  assert.ok(q.take('DOM-2', ask('b')).granted);
  assert.deepEqual(q.snapshot().running.map((e) => e.slots), [2, 1]);
  assert.equal(q.snapshot().most, 3);
});

test('a run that takes less than it asked for gives the rest back after two minutes, and has it again when it needs it', async () => {
  const { c, now, look } = computer();
  const clock = { t: 0 };
  const q = new Heavy(() => 1, () => clock.t, () => 60, () => c);
  const process = (pid, parent, gb) => ({ pid, parent, memory: gb * GB, cpu: 0, age: 60_000 });
  const minute = async (gb, times) => {
    now.processes = [process(10, 1, 1), process(11, 10, gb)];
    for (; times; times--) {
      await look(1, { 'DOM-1': 10 });
      clock.t += 15_000;
      q.beat('DOM-1', 'a');
      q.turn();
    }
    return q.snapshot().running.find((e) => e.run === 'DOM-1').slots;
  };
  await look();
  assert.ok(q.take('DOM-1', { token: 'a', program: 'pwsh', slots: 2 }).granted);
  assert.equal(await minute(0, 7), 2, 'an engine may still be starting');
  assert.equal(await minute(0, 1), 1, 'it only waits for another build');
  assert.equal(await minute(12, 2), 2, 'now it compiles');
  assert.equal(await minute(0, 7), 2);
  assert.equal(await minute(0, 1), 1);
  now.processes = [];
  assert.equal(c.settled('DOM-1', clock.t), Infinity, 'a program that has just started is not judged by the one before it');
  await look(8, { 'DOM-1': 10 });
  assert.equal(c.settled('DOM-1', 0), Infinity, 'the system told nothing: not measured, not idle');
});
