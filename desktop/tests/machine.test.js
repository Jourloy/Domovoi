const assert = require('node:assert/strict');
const { test } = require('node:test');
const { gpuTimes, parseGpuTimes, parseIoreg, parseNvidia, parsePs, parseSwap, processes } = require('../src/machine');

test('the load of the graphics card is read from what the system prints', () => {
  const ioreg = '"PerformanceStatistics" = {"In use system memory (driver)"=0,"Alloc system memory"=12107759616,"Device Utilization %"=33,"In use system memory"=1872347136}';
  assert.deepEqual(parseIoreg(ioreg), { percent: 33, memory: 1872347136 });
  assert.equal(parseIoreg(null), null);
  assert.deepEqual(parseNvidia('47, 2048\n12, 512\n'), { percent: 47, memory: 2048 * 1024 ** 2 });
  assert.equal(parseNvidia('[N/A], [N/A]\n'), null);
  assert.equal(parseNvidia(undefined), null);
});

test('swap is read from sysctl', () => {
  assert.equal(parseSwap('total = 1024.00M  used = 228.50M  free = 795.50M  (encrypted)\n'), 228.5 * 1024 ** 2);
  assert.equal(parseSwap(null), null);
});

test('processes are read from ps of any system', () => {
  const read = (line) => parsePs(`${line}\n`)[0];
  assert.deepEqual(read('  125     1  40976   1:26.45 01-16:28:26'), { pid: 125, parent: 1, memory: 40976 * 1024, cpu: 86450, age: (40 * 3600 + 28 * 60 + 26) * 1000 });
  assert.equal(read('1 0 5 1272:51,71 06-05:49:39').cpu, (1272 * 60 + 51.71) * 1000, 'another language');
  assert.equal(read('7 1 5 1-02:00:00 2-00:00:00').cpu, 26 * 3600_000, 'Linux');
  assert.deepEqual(read('4 0 148 5321 90000\r'), { pid: 4, parent: 0, memory: 148 * 1024, cpu: 5321_000, age: 90000_000 }, 'Windows');
  assert.deepEqual(parsePs(null), []);
});

test('the time on the graphics card is added up by process', () => {
  const ioreg = `+-o AGXDeviceUserClient  <class AGXDeviceUserClient>
    "IOUserClientCreator" = "pid 10, Blender"
    "AppUsage" = ({"API"="Metal","accumulatedGPUTime"=5},{"API"="Metal","accumulatedGPUTime"=7})
+-o AGXDeviceUserClient  <class AGXDeviceUserClient>
    "AppUsage" = ({"API"="Metal","accumulatedGPUTime"=3})
    "IOUserClientCreator" = "pid 10, Blender"
+-o AGXDeviceUserClient  <class AGXDeviceUserClient>
    "IOUserClientCreator" = "pid 20, Dock"`;
  assert.deepEqual([...parseGpuTimes(ioreg)], [[10, 15], [20, 0]]);
  assert.equal(parseGpuTimes(null).size, 0);
});

test('this computer tells of its processes', async () => {
  const own = (await processes()).find((p) => p.pid === process.pid);
  assert.equal(own.parent, process.ppid);
  assert.ok(own.memory > 1024 ** 2 && own.age >= 0 && own.cpu >= 0);
  assert.ok((await gpuTimes()) instanceof Map);
});
