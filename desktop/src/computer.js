// Which computer this is, for the site to tell it from the owner's others: its system, its hardware and the name people know
// it by. On the site the name can be changed; what is found here is only the first one.
const { execFile } = require('child_process');
const os = require('os');
const machine = require('./machine');
const store = require('./store');

const SYSTEMS = { darwin: ['macos', 'Mac'], win32: ['windows', 'Windows'], linux: ['linux', 'Linux'] };

// macOS keeps the name its owner gave it apart from the host name.
const given = () => new Promise((resolve) => {
  if (process.platform !== 'darwin') return resolve('');
  execFile('/usr/sbin/scutil', ['--get', 'ComputerName'], { timeout: 5000 }, (e, out) => resolve(e ? '' : out));
});

// What the site takes: up to 80 characters, and never an empty name.
const clean = (...names) => [...names.map((n) => n.trim()).find(Boolean)].slice(0, 80).join('').trim();

// People see it on the site. It does not change while the app runs, and every agent's key tells it.
let specs;
const hardware = async () => ({
  osVersion: process.getSystemVersion?.() ?? os.release(), // Electron's; plain Node has only the version of the kernel
  arch: os.arch(),
  cpu: os.cpus()[0]?.model ?? '',
  cores: os.cpus().length,
  memory: os.totalmem(),
  gpu: await machine.gpuName(),
});

async function describe() {
  const [system, usual] = SYSTEMS[process.platform];
  return { installation: store.installation(), os: system, specs: await (specs ??= hardware()), name: clean(await given(), os.hostname().replace(/\.local$/, ''), usual) };
}

module.exports = { describe, clean };
