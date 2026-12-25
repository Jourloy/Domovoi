// Runs src/main.js in plain Node with Electron and the updater replaced: `node main-stub.js <site>`. The server there runs
// version 0.9.0, the app is 0.8.0. Prints what the app did with updates: by itself, then once the owner agreed.
const Module = require('module');
const EventEmitter = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');

const site = process.argv[2] ?? '';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-main-'));
Object.defineProperty(process, 'platform', { value: 'linux' }); // on macOS an update replaces the bundle of the running program
process.env.SHELL = '/usr/bin/false'; // the PATH of a login shell is of no use here
const account = site ? { user: { name: 'Ann' }, workspace: { id: '1', slug: 'home', name: 'Home' } } : null;
const agents = site ? { claude: { bin: '', key: Buffer.from('dmv_1').toString('base64') } } : {};
fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ site, account, agents, installation: '1', autoUpdate: true, autostart: false, mcp: { on: false, port: 13036 } }));

let did = [];
const autoUpdater = Object.assign(new EventEmitter(), {
  setFeedURL: ({ url }) => did.push(`feed ${url}`),
  checkForUpdates: async () => void did.push(autoUpdater.autoDownload ? 'check and download' : 'check'),
  downloadUpdate: async () => {
    did.push('download');
    setImmediate(() => autoUpdater.emit('update-downloaded', { downloadedFile: '/update', version: '0.9.0' }));
  },
  quitAndInstall: () => did.push('install'),
});
const nothing = () => new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => '' : key === 'then' ? undefined : nothing()), apply: nothing, construct: nothing });
const app = Object.assign(new EventEmitter(), { isPackaged: true, requestSingleInstanceLock: () => true, getPath: () => dir, getVersion: () => '0.8.0', getPreferredSystemLanguages: () => ['en-US'], setAppUserModelId() {}, whenReady: async () => {}, quit() {} });
const handlers = {};
const electron = {
  app,
  ipcMain: { on() {}, handle: (name, handler) => (handlers[name] = handler) },
  nativeTheme: {},
  powerMonitor: new EventEmitter(),
  safeStorage: { encryptStringAsync: async (text) => Buffer.from(text), decryptStringAsync: async (sealed) => ({ result: sealed.toString() }) },
  ...Object.fromEntries(['BrowserWindow', 'Tray', 'Menu', 'Notification', 'dialog', 'shell', 'nativeImage'].map((name) => [name, nothing()])),
};
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? electron : name === 'electron-updater' ? { autoUpdater } : load(name, ...rest));
process.resourcesPath = path.join(__dirname, '..');
globalThis.fetch = async (url) =>
  url.endsWith('/me') ? Response.json({ user: { id: '1', name: 'Claude' }, workspaces: [{ slug: 'home' }], version: '0.9.0' }) : new Response('{}', { status: 404 });

require('../src/main.js');
const settle = () => new Promise((resolve) => setTimeout(resolve, 500));
(async () => {
  await settle();
  const alone = did;
  did = [];
  const { updateOffered: offered } = handlers.snapshot();
  if (offered) await handlers['install-update']();
  await settle();
  fs.rmSync(dir, { recursive: true, force: true });
  process.stdout.write(`\n${JSON.stringify({ alone, offered, agreed: did })}`, () => process.exit());
})();
