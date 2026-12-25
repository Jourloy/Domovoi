const { contextBridge, ipcRenderer } = require('electron');

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);
const on = (channel) => (cb) => ipcRenderer.on(channel, (_, payload) => cb(payload));

contextBridge.exposeInMainWorld('language', ipcRenderer.sendSync('language')); // before the page draws anything
contextBridge.exposeInMainWorld('domovoi', {
  snapshot: call('snapshot'),
  setTheme: call('set-theme'),
  setLanguage: call('set-language'),
  runs: call('runs'),
  log: call('log'),
  machine: call('machine'),
  localAgents: call('local-agents'),
  saveSettings: call('save-settings'),
  signIn: call('sign-in'),
  cancelSignIn: call('cancel-sign-in'),
  signOut: call('sign-out'),
  pickFolder: call('pick-folder'),
  stopJob: call('stop-job'),
  wrapUpJob: call('wrap-up-job'),
  startJob: call('start-job'),
  reorderQueue: call('reorder-queue'),
  setPaused: call('set-paused'),
  updateCopy: call('update-copy'),
  copyLog: call('copy-log'),
  openTestBuild: call('open-test-build'),
  showTestBuild: call('show-test-build'),
  openExternal: call('open-external'),
  openIntegrations: call('open-integrations'),
  checkUpdates: call('check-updates'),
  installUpdate: call('install-update'),
  setMock: call('set-mock'),
  onSnapshot: on('snapshot'),
  onLine: on('line'),
  onRun: on('run'),
  onHistoryChanged: on('history-changed'),
});
