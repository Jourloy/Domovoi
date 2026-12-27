// Settings, runner state, run history and logs, all in the app's userData folder.
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

const DIR = app.getPath('userData');
const LOG_DIR = path.join(DIR, 'logs');
fs.mkdirSync(LOG_DIR, { recursive: true });
const file = (name) => path.join(DIR, name);

// Only what belongs to this computer: how agents work is set on the site (see work.js).
const agent = { bin: '', key: '' };
const DEFAULTS = {
  site: '', // the Domovoi site the agents' keys were given by, set at sign-in
  installation: '', // what this computer is known to the site by, made up once (see computer.js)
  account: null, // who signed in through the browser: { user: { name }, workspace: { id, slug, name } }
  folders: {}, // project id → its folder here
  copies: {}, // project id → { on, build }: the folder follows what another computer pushes, build is the command after that (see copies.js)
  approvals: {}, // project id → hashes of the commands of releases and test builds the owner allowed on this computer (see shipping.js)
  agents: { claude: agent, codex: agent, antigravity: agent },
  theme: 'system',
  language: 'system',
  autostart: true,
  autoUpdate: true,
  sounds: { on: true, volume: 60, click: true, task: true, intro: true }, // volume in percent
  mcp: { on: true, port: 13036 }, // the local MCP server for the owner's own sessions (see mcp.js)
};

function read(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file(name), 'utf8'));
  } catch {
    return fallback;
  }
}

function write(name, value) {
  const temp = file(`.${name}.tmp`);
  fs.writeFileSync(temp, JSON.stringify(value, null, 2));
  fs.renameSync(temp, file(name));
}

// Until the site has settings of its own, what older versions kept here comes along too: it is brought there once.
function loadSettings() {
  const s = { ...DEFAULTS, ...read('settings.json', {}) };
  s.sounds = { ...DEFAULTS.sounds, ...s.sounds };
  s.mcp = { ...DEFAULTS.mcp, ...s.mcp };
  s.agents = Object.fromEntries(Object.entries(DEFAULTS.agents).map(([id, d]) => [id, { ...d, ...s.agents?.[id] }]));
  return s;
}

function installation() {
  const s = loadSettings();
  if (s.installation) return s.installation;
  s.installation = randomUUID();
  write('settings.json', s);
  return s.installation;
}

// The site has the settings now: what older versions kept goes, except for the folders. projects: those of the workspace.
function dropOlder(projects) {
  const s = loadSettings();
  if (!s.projects) return;
  for (const p of projects) s.folders = { ...s.folders, ...(s.projects[p.name]?.folder && { [p.id]: s.projects[p.name].folder }) };
  const kept = Object.fromEntries(Object.keys(DEFAULTS).map((key) => [key, s[key]]));
  kept.agents = Object.fromEntries(Object.entries(s.agents).map(([id, { bin, key }]) => [id, { bin, key }]));
  write('settings.json', kept);
}

// Agent keys are stored encrypted with safeStorage: DPAPI on Windows, Keychain on macOS, the secret service on Linux.
const seal = async (plain) => (plain ? (await safeStorage.encryptStringAsync(plain)).toString('base64') : '');
const unseal = async (sealed) => (sealed ? (await safeStorage.decryptStringAsync(Buffer.from(sealed, 'base64'))).result : '');

// The workspace the app is signed in to, as one string.
const home = (s) => s.account && `${s.site}/w/${s.account.workspace.slug}`;

// site: the workspace on the Domovoi site the issue identifiers in here belong to (see Runner.tick); work: how agents
// work there, as it was last read; sentRuns: how many lines of runs.jsonl have gone to the site's statistics; limits: agent →
// { until, known }, when an agent whose subscription limit is used up takes work again (see Runner.limit); pictures:
// the same for its image tool, with the jobs that ran into it (see Runner.outOfPictures); totals: Codex thread →
// the tokens it had used by the end of its last run (see agents.js); copies: project id → { built, failed }, the commits its
// folder was last built from and last failed to (see copies.js); unlanded: issue → its commits that are not on the server's main
// branch yet (see mainline.js); saves: issue → { own, refs, failed }, those kept on the server for other computers (see saves.js);
// begun: runs of shared projects that go on now, which start again if the app dies.
const STATE_DEFAULT = () => ({ site: '', work: null, sessions: {}, groomed: [], council: {}, pending: {}, failed: {}, retry: {}, givenUp: {}, videos: {}, evaluations: {}, queueOrder: [], limits: {}, pictures: {}, totals: {}, copies: {}, unlanded: {}, saves: {}, begun: {}, marks: {}, given: {}, left: {}, commentsSince: new Date().toISOString(), day: '', runs: 0, sentRuns: 0 });

module.exports = {
  DIR,
  LOG_DIR,
  file,
  loadSettings,
  installation,
  saveSettings: (s) => write('settings.json', s),
  dropOlder,
  seal,
  unseal,
  home,
  freshState: STATE_DEFAULT,
  loadState: () => ({ ...STATE_DEFAULT(), ...read('state.json', {}) }),
  saveState: (s) => write('state.json', s),
  appendRun: (run) => fs.appendFileSync(file('runs.jsonl'), JSON.stringify(run) + '\n'),
  readRuns: () =>
    fs.existsSync(file('runs.jsonl'))
      ? fs.readFileSync(file('runs.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
      : [],
  removeAnalysisRuns(site, missing, sent) {
    // A run may have ended while the server checked the IDs. Preserve the new lines and the sync cursor.
    const runs = this.readRuns();
    let removed = 0;
    const keep = runs.filter((r, i) => {
      if (r.site !== site || r.kind !== 'analysis' || !missing.has(r.issue)) return true;
      if (i < sent) removed++;
      if (/^[a-f0-9-]{36}$/.test(r.issue) && Object.hasOwn(DEFAULTS.agents, r.agent)) {
        fs.rmSync(this.logFile(r.agent, r.issue), { force: true });
      }
      return false;
    });
    if (keep.length !== runs.length) {
      fs.writeFileSync(file('.runs.tmp'), keep.map(r => JSON.stringify(r) + '\n').join(''));
      fs.renameSync(file('.runs.tmp'), file('runs.jsonl'));
    }
    return sent - removed;
  },
  logFile: (agentId, issueId) => path.join(LOG_DIR, `${issueId}.${agentId}.jsonl`),
};
