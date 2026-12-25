// How loaded this computer is, for the Overview and the site's page "Now". Asked every two seconds while one of them is open, and once a minute
// for the chart of the day (pulse.js).
const { execFile } = require('child_process');
const os = require('os');

// What a program prints: null when it fails, undefined when there is no such program.
const run = (bin, args) => new Promise((resolve) => execFile(bin, args, { timeout: 5000, windowsHide: true }, (e, out) => resolve(e ? (e.code === 'ENOENT' ? undefined : null) : out)));

let before = os.cpus();

// The share of time the cores were busy since the last call, in percent.
function cpu() {
  const now = os.cpus();
  let busy = 0;
  let all = 0;
  now.forEach(({ times }, i) => {
    for (const [kind, ms] of Object.entries(times)) {
      const spent = ms - (before[i]?.times[kind] ?? 0);
      all += spent;
      if (kind !== 'idle') busy += spent;
    }
  });
  before = now;
  return { percent: all > 0 ? Math.round((busy / all) * 100) : 0, cores: now.length };
}

async function memory() {
  const total = os.totalmem();
  if (process.platform !== 'darwin') return { total, used: total - os.freemem(), swap: null };
  // Files macOS keeps in memory are given up when it is needed, so Activity Monitor does not count them as used either.
  const m = process.getSystemMemoryInfo();
  const swap = parseSwap(await run('/usr/sbin/sysctl', ['-n', 'vm.swapusage']));
  return { total, used: (m.total - m.free - m.fileBacked - m.purgeable) * 1024, swap };
}

const parseSwap = (out) => {
  const used = out?.match(/used = ([\d.]+)M/)?.[1];
  return used ? Number(used) * 1024 ** 2 : null;
};

// macOS tells of any card; elsewhere only NVIDIA's own tool does.
let noGpu = false;
async function gpu() {
  if (noGpu) return null;
  if (process.platform === 'darwin') return parseIoreg(await run('/usr/sbin/ioreg', ['-r', '-d', '1', '-w', '0', '-c', 'IOAccelerator']));
  const out = await run('nvidia-smi', ['--query-gpu=utilization.gpu,memory.used', '--format=csv,noheader,nounits']);
  noGpu = out === undefined; // not looked for again until the app starts anew
  return parseNvidia(out);
}

// The name of the graphics card, empty when the system does not tell. Of several the first one is named.
async function gpuName() {
  if (process.platform === 'darwin') return (await run('/usr/sbin/ioreg', ['-r', '-d', '1', '-w', '0', '-c', 'IOAccelerator']))?.match(/"model" = <?"([^"]+)"/)?.[1] ?? '';
  const out = process.platform === 'win32'
    ? await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_VideoController).Name'])
    : await run('nvidia-smi', ['--query-gpu=name', '--format=csv,noheader']);
  return out?.trim().split(/\r?\n/)[0] ?? '';
}

function parseIoreg(out) {
  const percent = out?.match(/"Device Utilization %"=(\d+)/)?.[1];
  const used = out?.match(/"In use system memory"=(\d+)/)?.[1];
  return percent ? { percent: Number(percent), memory: used ? Number(used) : null } : null;
}

// One line per card; the first one is shown.
function parseNvidia(out) {
  const m = out?.match(/^(\d+), (\d+)/);
  return m ? { percent: Number(m[1]), memory: Number(m[2]) * 1024 ** 2 } : null;
}

// Every process: { pid, parent, memory in bytes, cpu and age in ms }. Nothing where the system does not tell.
const WINDOWS_PS = "$now = Get-Date; Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -and $_.CreationDate } | ForEach-Object { '{0} {1} {2} {3} {4}' -f $_.ProcessId, $_.ParentProcessId, [math]::Floor($_.WorkingSetSize / 1024), [math]::Floor(($_.KernelModeTime + $_.UserModeTime) / 10000000), [math]::Floor(($now - $_.CreationDate).TotalSeconds) }";
async function processes() {
  if (process.platform === 'win32') return parsePs(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_PS]));
  return parsePs(await run('ps', ['-axo', 'pid=,ppid=,rss=,time=,etime=']));
}

// Times are [[days-]hours:]minutes:seconds, plain seconds from Windows; a system in another language may write 1:02,5.
const parseTime = (text) => {
  const [clock, days = 0] = text.replace(',', '.').split('-').reverse();
  return (clock.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) + days * 86400) * 1000;
};
const parsePs = (out) =>
  (out ?? '').split('\n').map((line) => line.trim().split(/\s+/)).filter((row) => row.length === 5)
    .map(([pid, parent, kb, cpu, age]) => ({ pid: Number(pid), parent: Number(parent), memory: kb * 1024, cpu: parseTime(cpu), age: parseTime(age) }));

// How long each process has kept the graphics card busy, pid → time in the card's own units. Only Macs with Apple's chips tell.
const gpuTimes = async () => parseGpuTimes(process.platform === 'darwin' ? await run('/usr/sbin/ioreg', ['-r', '-d', '1', '-w', '0', '-c', 'AGXDeviceUserClient']) : null);
function parseGpuTimes(out) {
  const times = new Map();
  for (const client of (out ?? '').split('+-o ')) {
    const pid = Number(client.match(/"IOUserClientCreator" = "pid (\d+),/)?.[1]);
    const spent = [...client.matchAll(/"accumulatedGPUTime"=(\d+)/g)].reduce((sum, m) => sum + Number(m[1]), 0);
    if (pid) times.set(pid, (times.get(pid) ?? 0) + spent);
  }
  return times;
}

async function measure() {
  const [m, g] = await Promise.all([memory(), gpu()]);
  return { cpu: cpu(), memory: m, gpu: g };
}

// The window and the site ask on their own: one reading serves both, or the CPU would be measured over a moment.
let last = { at: 0, reading: null };
function load() {
  if (Date.now() - last.at > 1000) last = { at: Date.now(), reading: measure() };
  return last.reading;
}

module.exports = { load, memory, gpu, gpuName, processes, gpuTimes, parseIoreg, parseNvidia, parseSwap, parsePs, parseGpuTimes };
