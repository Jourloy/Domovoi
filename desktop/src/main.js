// Domovoi lives in the tray: closing the window hides it, the runner keeps following the Domovoi site.
const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, dialog, shell, nativeImage, nativeTheme, powerMonitor } = require('electron');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { autoUpdater } = require('electron-updater');
const connect = require('./connect');
const { LANGUAGES, speak, t } = require('./ui/language');

if (!app.requestSingleInstanceLock()) {
  app.quit(); // the running instance shows its window (second-instance)
  return;
}

// Started from the Dock or a desktop menu, the app gets a bare PATH; agents need the user's own
// (Homebrew, nvm, ~/.local/bin), so take it from a login shell. Before agents.js looks up its CLIs.
if (process.platform !== 'win32') {
  try {
    const env = execFileSync(process.env.SHELL || '/bin/sh', ['-ilc', 'env'], { encoding: 'utf8', timeout: 5000 });
    const line = env.split('\n').findLast((l) => l.startsWith('PATH='));
    if (line) process.env.PATH = line.slice(5);
  } catch {}
}

// A dev build can run on a mock site and mock agent CLIs (switched in Settings → Development); its data then lives apart, in userData/mock.
const DEV_FLAGS = path.join(app.getPath('userData'), 'dev.json');
const MOCK = !app.isPackaged && (() => {
  try {
    return JSON.parse(fs.readFileSync(DEV_FLAGS, 'utf8')).mock === true;
  } catch {
    return false;
  }
})();
// Our site; a dev build may be pointed at a local one. The owner may sign in to a server of their own instead.
const SITE = (!app.isPackaged && process.env.DOMOVOI_SITE) || connect.CLOUD;
if (MOCK) app.setPath('userData', path.join(app.getPath('userData'), 'mock'));

const store = require('./store');
if (MOCK) require('./mock').install(); // before the runner takes the site client and the agents
const AGENTS = require('./agents');
const { Runner } = require('./runner');
const { DomovoiApp } = require('./domovoi');
const computer = require('./computer');
const mcp = require('./mcp');
const hooks = require('./hooks');
const machine = require('./machine');
const live = require('./live');
const pulse = require('./pulse');
const temp = require('./temp');
const logs = require('./logs');
const updates = require('./updates');
const integrations = require('./integrations');

const ROOT = path.join(__dirname, '..');
const asset = (...p) => (app.isPackaged ? path.join(process.resourcesPath, ...p) : path.join(ROOT, ...p));
const runner = new Runner(asset('prompts'));
let queueError = '';
function personalWork() {
  runner.heavy.prune();
  return runner.heavy.list.some((e) => e.local);
}
let win = null;
let tray = null;
let quitting = false;
let updateReady = false;
let updateFile = '';
let updateVersion = '';
let updateOffered = ''; // the version of the owner's own server, newer than this app
let updateWanted = false; // the owner agreed to it

// A dev run is Electron's own bundle, with Electron's icon, so it sets ours each time the Dock icon comes back.
function showDock() {
  app.dock?.show().then(() => {
    if (!app.isPackaged) app.dock.setIcon(asset('build', 'icon-mac.png'));
  });
}

function showWindow() {
  if (!win) {
    win = new BrowserWindow({
      width: 1240,
      height: 840,
      minWidth: 900,
      minHeight: 600,
      title: 'Domovoi',
      icon: asset('build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#080916' : '#0e0f0e',
      autoHideMenuBar: true,
      show: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js') },
    });
    win.loadFile(path.join(__dirname, 'ui', 'index.html'));
    win.once('ready-to-show', () => win.show());
    win.on('close', (e) => {
      if (!quitting) {
        e.preventDefault();
        win.hide();
        app.dock?.hide(); // on macOS the Dock icon shows only while the window is open
      }
    });
    win.on('closed', () => (win = null));
    // The page lives in a process of its own. Without it the window stays blank until the page is loaded again; the pause
    // keeps a page that dies at once from being started over and over.
    win.webContents.on('render-process-gone', (_, { reason, exitCode }) => {
      fs.appendFileSync(store.file('logs/window.log'), `${new Date().toISOString()} ${app.getVersion()} ${reason} ${exitCode}\n`);
      setTimeout(() => win?.webContents.reload(), 1000);
    });
    win.on('unresponsive', () => win.webContents.forcefullyCrashRenderer()); // a page that hangs is loaded again the same way
    win.webContents.setWindowOpenHandler(({ url }) => {
      shell.openExternal(url);
      return { action: 'deny' };
    });
    showDock();
    return;
  }
  showDock();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// The language chosen in Settings, or the first one of the system that the app has.
let language;
function setLanguage(chosen) {
  const known = (tag) => Object.keys(LANGUAGES).find((code) => code.split('-')[0] === tag.split('-')[0]);
  const code = chosen === 'system' ? (app.getPreferredSystemLanguages().map(known).find(Boolean) ?? 'en') : chosen;
  language = { code, texts: code === 'en' ? {} : require(`./languages/${code}.json`) };
  speak(language.code, language.texts);
}

const send = (channel, payload) => win?.webContents.send(channel, payload);

function refreshTray() {
  const s = runner.settings();
  const { running, shipping, testing } = runner.snapshot();
  const status = shipping ? t('releasing {project}', { project: shipping.project }) : testing ? t('building {project}', { project: testing.project }) : s.pausedHere ? t('paused') : s.paused ? t('paused on the site') : running.length ? t('working on {issues}', { issues: running.map((j) => j.id).join(', ') }) : t('waiting for issues');
  tray.setToolTip(`Domovoi — ${status}`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `Domovoi: ${status}`, enabled: false },
      { type: 'separator' },
      { label: t('Open Domovoi'), click: showWindow },
      { label: s.pausedHere ? t('Resume this computer') : t('Pause this computer'), click: () => setPaused(!s.pausedHere).catch((e) => dialog.showErrorBox(s.pausedHere ? t("Couldn't resume Domovoi") : t("Couldn't pause Domovoi"), e.message)) },
      { type: 'separator' },
      { label: t('Quit'), click: () => quit() },
    ]),
  );
}

// Throws when the site cannot be told of it: then nothing is paused.
async function setPaused(paused) {
  await runner.pause(paused);
  refreshTray();
  send('snapshot', snapshot());
}

// beforeExit runs once the user agreed to stop running agents, right before the app quits.
async function quit(beforeExit) {
  const { running, shipping } = runner.snapshot();
  const local = personalWork();
  if (running.length || shipping || local) {
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      buttons: [t('Stop and quit'), t('Cancel')],
      defaultId: 1,
      message: t('Working on: {what}', { what: [...running.map((j) => j.id), ...(shipping ? [t('the release of {project}', { project: shipping.project })] : []), ...(local ? [t('personal commands')] : [])].join(', ') }),
      detail: [running.length && t('Agents will be stopped mid-task. Issues will stay in their current status.'), shipping && t('The release will have to be tried again on the site.'), local && t('Waiting personal commands will fail. Running personal commands will continue without their slots or build locks.')].filter(Boolean).join(' '),
    });
    if (response !== 0) return;
    runner.stopAll();
  }
  beforeExit?.();
  quitting = true;
  app.quit();
}

function applyAutostart(s) {
  if (!app.isPackaged) return; // in development the login item would point at electron.exe
  if (process.platform !== 'linux') return app.setLoginItemSettings({ openAtLogin: s.autostart, args: ['--hidden'] });
  // Electron has no login items on Linux: an XDG autostart entry does the same.
  const file = path.join(app.getPath('appData'), 'autostart', 'domovoi.desktop');
  if (!s.autostart) return fs.rmSync(file, { force: true });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `[Desktop Entry]\nType=Application\nName=Domovoi\nExec="${process.env.APPIMAGE || process.execPath}" --hidden\n`);
}

// The menu bar wants a 16pt template image (macOS tints it): tray.png, 32px, is its @2x.
function trayIcon() {
  const file = asset('build', 'tray.png');
  if (process.platform !== 'darwin') return nativeImage.createFromPath(file);
  const png = fs.readFileSync(file);
  const icon = nativeImage.createFromBuffer(png).resize({ width: 16, height: 16 });
  icon.addRepresentation({ scaleFactor: 2, buffer: png });
  icon.setTemplateImage(true);
  return icon;
}

// Keys never leave the main process: the UI only learns whether signing in gave one.
function publicSettings(s) {
  return { ...s, agents: Object.fromEntries(Object.entries(s.agents).map(([id, a]) => [id, { ...a, key: '', hasKey: Boolean(s.account && a.key) }])) };
}

function snapshot() {
  const s = runner.settings();
  return {
    settings: publicSettings(s),
    settingsUrl: s.account && `${store.home(s)}/settings?tab=agents`, // where the rest of them is set
    agents: Object.fromEntries(Object.entries(AGENTS).map(([id, a]) => [id, { name: a.name, modes: a.modes, defaultBin: a.defaultBin, installed: fs.existsSync(runner.bin(s, id)), ready: runner.ready(s, id), mcp: mcp.url(id), connect: a.connect(mcp.url(id)) }])),
    mcpError: mcp.error(),
    mcpRunning: mcp.running(),
    runner: runner.snapshot(),
    version: app.getVersion(),
    updateReady,
    updateVersion,
    updateOffered,
    updateWanted,
    ownServer: ownServer(s),
    dev: !app.isPackaged,
    mock: MOCK,
  };
}

ipcMain.handle('snapshot', () => snapshot());
ipcMain.handle('set-theme', (_, theme) => {
  if (!['system', 'light', 'dark'].includes(theme)) throw new Error('Unknown theme');
  store.saveSettings({ ...store.loadSettings(), theme });
  nativeTheme.themeSource = theme;
});
ipcMain.on('language', (e) => (e.returnValue = language));
// The window loads itself again after this, in the new language.
ipcMain.handle('set-language', (_, chosen) => {
  if (chosen !== 'system' && !Object.hasOwn(LANGUAGES, chosen)) throw new Error('Unknown language');
  store.saveSettings({ ...store.loadSettings(), language: chosen });
  setLanguage(chosen);
  refreshTray();
});
ipcMain.handle('runs', () => store.readRuns());
ipcMain.handle('machine', async () => ({ ...(await machine.load()), heavy: runner.heavy.snapshot(true) }));
ipcMain.handle('local-agents', (_, agent, enabled) => {
  if (MOCK) return;
  if (Object.hasOwn(AGENTS, agent) && typeof enabled === 'boolean') hooks.configure(agent, runner.commandDir, enabled);
  const status = (id) => {
    try {
      return hooks.configure(id, runner.commandDir);
    } catch (e) {
      return { error: e.message };
    }
  };
  return { bin: path.join(runner.commandDir, process.platform === 'win32' ? 'domovoi.cmd' : 'domovoi'), error: queueError, agents: Object.fromEntries(Object.keys(AGENTS).map((id) => [id, status(id)])) };
});
ipcMain.handle('log', (_, agentId, issue) => {
  const file = store.logFile(agentId, issue);
  if (!fs.existsSync(file)) return [];
  const parse = AGENTS[agentId].parser();
  const lines = [];
  for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!raw.trim() || raw.startsWith('[stderr]')) continue;
    try {
      const ev = JSON.parse(raw);
      lines.push(...(ev.domovoi ? [ev.domovoi] : (parse(ev).lines ?? [])));
    } catch {}
  }
  return lines;
});
ipcMain.handle('save-settings', async (_, patch) => {
  const current = store.loadSettings();
  if (patch.mcp && !(Number.isInteger(patch.mcp.port) && patch.mcp.port >= 1024 && patch.mcp.port <= 65535)) throw new Error(t('The port is a number from 1024 to 65535'));
  const next = { ...current, ...patch, agents: { ...current.agents } };
  // A patch may name only some agents and some of their fields; keys come only from signing in.
  for (const [id, a] of Object.entries(patch.agents ?? {})) next.agents[id] = { ...current.agents[id], ...a };
  store.saveSettings(next);
  applyAutostart(next);
  if (updatesAlone()) installUpdate(); // an update downloaded while it was off
  if (JSON.stringify(next.mcp) !== JSON.stringify(current.mcp)) await applyMcp(next);
  runner.poke();
  return snapshot();
});

// The owner's own sessions reach the tracker through it: on or off, and on which port, is set in Settings.
async function applyMcp({ mcp: { on, port } }) {
  if (MOCK) return;
  await mcp.stop();
  if (on) await mcp.start(runner, store.file('runs/mcp'), port).catch(() => {}); // the window says why
}
// The keys of a sign-in that is over stop working on the site too, once the agents still running on them are done.
async function revokeKeys(s) {
  const apps = await Promise.all(Object.values(s.agents).filter((a) => a.key).map(async (a) => new DomovoiApp(s.site, await store.unseal(a.key))));
  const revoke = () => apps.forEach((app) => app.revoke().catch(() => {})); // already revoked on the site, or it is out of reach
  if (runner.snapshot().running.length) runner.once('idle', revoke);
  else revoke();
}

function saveAccount(s) {
  store.saveSettings(s);
  runner.poke();
  refreshTray();
  return snapshot();
}

// Signs in through the browser: every agent whose CLI is installed gets its key to the workspace chosen there.
// server: the address of a server of the owner's own, empty for ours.
ipcMain.handle('sign-in', async (_, server) => {
  const ids = Object.keys(AGENTS).filter((id) => fs.existsSync(runner.bin(store.loadSettings(), id)));
  if (!ids.length) throw new Error(t('Install the CLI of at least one agent first'));
  const site = server?.trim() ? connect.serverOrigin(server) : SITE;
  if (site !== SITE && !MOCK) await connect.reach(site);
  const { user, workspace, agents } = await connect.signIn(site, ids.map((id) => AGENTS[id].name), await computer.describe(), (url) => shell.openExternal(url));
  const keys = new Map(await Promise.all(ids.map(async (id, i) => [id, await store.seal(agents[i].key)])));
  const old = store.loadSettings(); // read now: the window may have saved something meanwhile
  const next = { ...old, site, account: { user, workspace } };
  next.agents = Object.fromEntries(Object.entries(old.agents).map(([id, a]) => [id, { ...a, key: keys.get(id) ?? '' }]));
  saveAccount(next);
  await revokeKeys(old);
  await runner.refresh(); // the window goes on with the projects and settings of the workspace
  checkUpdates();
  showWindow();
  return snapshot();
});
ipcMain.handle('cancel-sign-in', () => connect.cancelSignIn());
ipcMain.handle('sign-out', async () => {
  const old = store.loadSettings();
  const result = saveAccount({ ...old, account: null, agents: Object.fromEntries(Object.entries(old.agents).map(([id, a]) => [id, { ...a, key: '' }])) });
  await revokeKeys(old);
  return result;
});
ipcMain.handle('pick-folder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  return r.canceled ? '' : r.filePaths[0];
});
ipcMain.handle('stop-job', (_, id) => runner.stop(id));
ipcMain.handle('wrap-up-job', (_, id) => runner.wrapUp(id));
ipcMain.handle('start-job', (_, id) => runner.startNow(id));
ipcMain.handle('reorder-queue', (_, ids) => runner.reorder(ids));
ipcMain.handle('set-paused', (_, paused) => setPaused(paused));
ipcMain.handle('update-copy', (_, id) => void runner.copies.now(id));
ipcMain.handle('copy-log', (_, id) => runner.copies.log(id));
ipcMain.handle('open-test-build', (_, id) => openTestBuild(id));
ipcMain.handle('show-test-build', (_, id) => shell.openPath(runner.parcels.builds.find((b) => b.id === id)?.folder ?? runner.parcels.home));
ipcMain.handle('open-external', (_, url) => shell.openExternal(url));
ipcMain.handle('open-integrations', () => {
  fs.mkdirSync(integrations.DIR, { recursive: true });
  return shell.openPath(integrations.DIR);
});
ipcMain.handle('check-updates', async () => {
  if (!app.isPackaged) return null;
  if (ownServer(store.loadSettings())) return (await offerUpdate()) || null;
  return autoUpdater.checkForUpdates().then((r) => r?.updateInfo?.version ?? null);
});
ipcMain.handle('install-update', async () => {
  if (updateReady || !updateOffered) return installUpdate();
  updateWanted = true;
  autoUpdater.autoInstallOnAppQuit = process.platform !== 'darwin';
  send('snapshot', snapshot());
  try {
    await autoUpdater.checkForUpdates();
    await autoUpdater.downloadUpdate(); // goes on in 'update-downloaded'
  } catch (e) {
    updateWanted = false;
    send('snapshot', snapshot());
    throw new Error(t('Domovoi {version} was not downloaded: {error}', { version: updateOffered, error: e.message.split('\n')[0] }));
  }
});
// Mock mode is chosen at start (it moves userData), so switching it restarts the app.
ipcMain.handle('set-mock', (_, mock) => {
  if (app.isPackaged || mock === MOCK) return;
  return quit(() => {
    fs.writeFileSync(DEV_FLAGS, JSON.stringify({ mock }));
    app.relaunch();
  });
});

runner.on('line', (e) => send('line', e));
runner.on('status', () => {
  refreshTray();
  send('snapshot', snapshot());
});
runner.on('run', (r) => send('run', r));
runner.on('watched', live.watcher(runner, machine.load));
runner.on('history-changed', () => send('history-changed'));
runner.on('copy-failed', ({ project, state, text }) => {
  const note = new Notification({ title: state === 'broken' ? t('{project} did not build here', { project }) : t('{project} was not updated here', { project }), body: text });
  note.on('click', showWindow);
  note.show();
});
// What a person waited for is here: a click opens it.
runner.on('test-build', ({ id, project, name, issues }) => {
  const note = new Notification({ title: t('{project} is ready to try: {name}', { project, name }), body: `${issues.length ? `${issues.join(', ')}. ` : ''}${t('Click to open the build.')}` });
  note.on('click', () => openTestBuild(id));
  note.show();
});
async function openTestBuild(id) {
  const target = runner.parcels.target(id);
  const error = target && (await shell.openPath(target));
  if (error) dialog.showErrorBox(t("The build didn't open"), error);
}
// A release runs commands from the project's repository outside any sandbox: the first time, and when they change, the owner
// sees them here. A stop on the site closes the question, except on macOS: a box without a window stays there, and its
// answer changes nothing.
runner.on('shipping-asks', async ({ kind, file, project, target, steps, signal, answer }) => {
  const release = kind === 'release';
  const note = new Notification({ title: release ? t('{project}: allow the release on this computer?', { project }) : t('{project}: allow the build on this computer?', { project }), body: t('Look at the commands before they run here for the first time.') });
  note.show();
  app.focus({ steal: true });
  const { response } = await dialog.showMessageBox({
    type: 'question',
    buttons: [t('Allow'), t("Don't allow")],
    defaultId: 1,
    cancelId: 1,
    message: release ? t('Release {project} ({target}) from this computer?', { project, target }) : t('Build {project} ({target}) for tests on this computer?', { project, target }),
    detail: `${release ? t("These commands come from {file} in the project's repository. They run with your rights, now and in later releases until they change. The scripts they start may change with the project.", { file }) : t("These commands come from {file} in the project's repository. They run with your rights, now and in later builds until they change. The scripts they start may change with the project.", { file })}\n\n${steps.join('\n')}`,
    signal,
  });
  if (!signal.aborted) await answer(response === 0);
});
if (MOCK) runner.on('run', (r) => require('./mock').afterRun(r, runner.settings()));
for (const free of ['idle', 'copies-done', 'shipping-done', 'test-build-done']) runner.on(free, () => updateReady && (updatesAlone() || updateWanted) && installUpdate());

const ownServer = (s) => Boolean(s.site && s.site !== connect.CLOUD);
// Before the first sign-in nobody knows whose server it will be, and the app has just been downloaded anyway.
const updatesAlone = () => {
  const s = store.loadSettings();
  return s.autoUpdate && Boolean(s.account || s.site) && !ownServer(s);
};
let checkUpdates = () => {};

// The server may have been updated since: the app is offered its version. Resolves to the version, if there is one.
async function offerUpdate() {
  const s = store.loadSettings();
  const key = Object.values(s.agents).find((a) => a.key)?.key;
  const version = await new DomovoiApp(s.site, await store.unseal(key)).version().catch(() => updateOffered);
  updateOffered = updates.newer(version, app.getVersion()) ? version : '';
  if (updateOffered) autoUpdater.setFeedURL(updates.feed(updateOffered));
  send('snapshot', snapshot());
  return updateOffered;
}

// Updates come from the releases on GitHub (updates.js); one is installed only while no agent is working.
let retryUpdate;
function installUpdate() {
  clearTimeout(retryUpdate);
  if (!updateReady || runner.snapshot().running.length || runner.copies.busy() || runner.shipping.busy() || runner.tests.busy() || runner.parcels.busy()) return;
  if (personalWork()) {
    retryUpdate = setTimeout(installUpdate, 5000);
    return;
  }
  if (process.platform !== 'darwin') {
    quitting = true;
    autoUpdater.quitAndInstall(true, true);
  } else if (replaceMacBundle()) {
    quitting = true;
    app.relaunch();
    app.quit();
  } else {
    updateWanted = false;
    runner.poke(); // the agents take issues again until the next check
    send('snapshot', snapshot());
  }
}

// Squirrel.Mac refuses a build without a Developer ID, so the app puts the new bundle in its own place.
// electron-updater has already checked the archive against the manifest's sha512.
function replaceMacBundle() {
  const bundle = path.resolve(process.execPath, '../../..');
  let staging;
  updateReady = false; // a failed attempt waits for the next check
  try {
    staging = fs.mkdtempSync(path.join(path.dirname(bundle), '.domovoi-update-')); // same volume, so a rename is enough
    const old = path.join(staging, 'old.app');
    execFileSync('/usr/bin/ditto', ['-x', '-k', updateFile, staging]);
    fs.renameSync(bundle, old);
    try {
      fs.renameSync(path.join(staging, 'Domovoi.app'), bundle);
    } catch (e) {
      fs.renameSync(old, bundle);
      throw e;
    }
    return true;
  } catch (e) {
    console.error('Update failed:', e);
    return false;
  } finally {
    if (staging) fs.rmSync(staging, { recursive: true, force: true });
  }
}

function setupUpdates() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  runner.holds = () => updateReady && (updatesAlone() || updateWanted); // so the agents running now are the last ones
  if (process.platform === 'darwin') {
    autoUpdater.autoInstallOnAppQuit = false; // keeps Squirrel.Mac out of it
    app.on('will-quit', () => updateReady && replaceMacBundle());
  }
  autoUpdater.on('update-downloaded', (e) => {
    updateReady = true;
    updateFile = e.downloadedFile;
    updateVersion = e.version;
    send('snapshot', snapshot());
    if (updatesAlone() || updateWanted) installUpdate();
  });
  autoUpdater.on('error', () => {});
  const check = checkUpdates = () => {
    const own = ownServer(store.loadSettings());
    autoUpdater.autoDownload = !own;
    if (own) {
      if (!updateWanted) updateReady = false; // downloaded for our site, before signing in to a server of one's own
      if (process.platform !== 'darwin') autoUpdater.autoInstallOnAppQuit = updateWanted;
      return offerUpdate();
    }
    if (process.platform !== 'darwin') autoUpdater.autoInstallOnAppQuit = true;
    updateOffered = '';
    autoUpdater.setFeedURL(updates.feed());
    return updatesAlone() && autoUpdater.checkForUpdates().catch(() => {});
  };
  check();
  // The site tells of a release at once; a copy that is signed out or was away checks on waking and every half an hour.
  runner.on('release', check);
  runner.on('online', () => ownServer(store.loadSettings()) && check()); // it may have been away for its own update
  powerMonitor.on('resume', check);
  setInterval(check, 30 * 60 * 1000);
}

app.on('second-instance', showWindow);
app.on('activate', showWindow); // macOS: a click on the Dock icon
app.on('will-quit', () => runner.copies.stop()); // it is built again after the next start
app.on('will-quit', () => {
  runner.shipping.stop();
  runner.tests.stop(); // it is built again after the next start, and a transfer goes on
  runner.parcels.stop();
});
app.on('window-all-closed', () => {}); // stay in the tray
// Cmd+Q and the Dock's Quit ask about running agents the same way the tray's Quit does.
// With nothing to ask about this quit goes on: a second app.quit() from inside this handler would be lost.
app.on('before-quit', (e) => {
  if (quitting) return;
  if (!runner.snapshot().running.length && !runner.shipping.busy() && !personalWork()) {
    quitting = true;
    return;
  }
  e.preventDefault();
  quit();
});
// Older versions kept a Linear token in MCP configs: a file for Claude and an entry in Antigravity's own config.
function dropLinearConfigs() {
  fs.rmSync(store.file('linear-mcp.claude.json'), { force: true });
  const file = path.join(app.getPath('home'), '.gemini', 'config', 'mcp_config.json');
  try {
    const config = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (config.mcpServers.linear?.serverUrl !== 'https://mcp.linear.app/mcp') return; // none, or the owner has pointed it elsewhere
    delete config.mcpServers.linear;
    fs.writeFileSync(file, JSON.stringify(config, null, 4));
  } catch {} // no such config
}

app.whenReady().then(() => {
  if (!MOCK) dropLinearConfigs();
  temp.sweep();
  if (!MOCK) {
    try {
      app.once('will-quit', require('./commands').serveLocal(runner.heavy, runner.commandDir));
    } catch (e) {
      queueError = e.message;
    }
  }
  logs.clean(store.LOG_DIR);
  setInterval(() => logs.clean(store.LOG_DIR), 24 * 60 * 60 * 1000);
  app.setAppUserModelId('com.jourloy.domovoi');
  const settings = store.loadSettings();
  nativeTheme.themeSource = settings.theme;
  setLanguage(settings.language);
  tray = new Tray(trayIcon());
  tray.on('click', showWindow);
  refreshTray();
  applyAutostart(settings);
  // macOS passes no arguments to login items, so it is asked how the app was started.
  const hidden = process.argv.includes('--hidden') || (process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin);
  if (hidden) app.dock?.hide();
  else showWindow();
  runner.start();
  powerMonitor.on('resume', () => runner.leases.keep()); // another computer may have taken the issues meanwhile
  pulse.start(runner, machine.load);
  applyMcp(store.loadSettings()).then(() => send('snapshot', snapshot()));
  setupUpdates();
});
