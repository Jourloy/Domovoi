// Dev builds only: fakes for the Domovoi site and the agent CLIs, so the whole app can be tried without a site.
// install() swaps them in before the runner loads; mock issues live in mock-site.json next to the mock settings.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const AGENTS = require('./agents');
const domovoi = require('./domovoi');
const connect = require('./connect');

const FILE = store.file('mock-site.json');
const AGENT_SCRIPT = path.join(__dirname, 'mock-agent.js');
const KEY = 'MOCK'; // the workspace's, opens issue numbers
const PROJECTS = ['Website', 'Mobile app', 'API', 'Docs'];
const STATES = ['Backlog', 'Todo', 'Claude', 'Codex', 'Antigravity', 'Council', 'In Progress', 'Testing', 'In Review', 'Done', 'Canceled'];
const TITLES = [
  'Fix the login redirect loop',
  'Add dark mode to settings',
  'Cache the project list',
  'Write tests for the billing webhook',
  'Rename the export button',
  'Speed up the search query',
  'Show an empty state in the inbox',
  'Retry failed uploads',
  'Log slow requests',
  'Translate the onboarding emails',
];
const pick = (list) => list[Math.floor(Math.random() * list.length)];

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return { next: 1, issues: [] };
  }
}

const save = (db) => fs.writeFileSync(FILE, JSON.stringify(db, null, 2));

class MockDomovoiApp {
  constructor(site, key) {
    this.key = key;
  }

  async revoke() {}

  async register() {}

  async viewer() {
    return { id: `mock:${this.key}`, name: `${this.key} (mock)` };
  }

  async workspace() {
    const statuses = STATES.map((name) => ({ id: name, name, type: name === 'Done' ? 'completed' : 'started' }));
    return { statuses, projects: PROJECTS.map((name) => ({ id: name, name })) };
  }

  async automation() {
    return load().automation ?? null;
  }

  // There is no page to turn projects on at, so all of them are.
  async setAutomation(input) {
    const db = { ...load(), automation: { ...input, projects: PROJECTS, agents: input.agents.map((a) => ({ ...a, statusId: a.statusId ?? a.id.replace('mock:', '') })) } };
    save(db);
    return db.automation;
  }

  async pause(paused) {
    const db = load();
    db.automation.paused = paused;
    save(db);
  }

  async report() {}

  async shipments() {
    return [];
  }

  async testBuilds() {
    return { builds: [], sends: [], receives: [] };
  }

  async branches() {}

  async rules() {
    return '';
  }

  async leases() {
    return null;
  }

  // Plays the owner: while nothing waits in the statuses Domovoi watches, and now and then anyway, an issue is put there.
  async issues(projects, states) {
    const db = load();
    const waiting = () => db.issues.filter((i) => projects.includes(i.project.name) && states.includes(i.state.name));
    if (!waiting().length || Math.random() < 0.2) {
      const id = `${KEY}-${db.next++}`;
      db.issues.push({ identifier: id, title: pick(TITLES), url: 'https://example.com', priority: 0, createdAt: new Date().toISOString(), state: { name: pick(states) }, project: { name: pick(projects) } });
      save(db);
    }
    return waiting().map((i) => ({ ...i, updatedAt: i.createdAt }));
  }

  async staged() {
    return [];
  }

  // The owner looks in on the mock site every half a minute.
  async changes(onChange, signal) {
    onChange();
    const timer = setInterval(onChange, 30_000);
    await new Promise((resolve) => signal.addEventListener('abort', resolve));
    clearInterval(timer);
  }

  async comments() {
    return [];
  }

  async updatedAt(identifier) {
    return load().issues.find((i) => i.identifier === identifier).createdAt;
  }

  async assign() {}

  async comment() {}

  async dropQuestion() {}
}

// A real agent moves its issue on through the site itself; a mock one cannot reach the mock site, so it is done here.
function afterRun(run, s) {
  const to = run.ok && { work: s.afterTesting, groom: s.groom.to, summary: s.council.to }[run.kind];
  if (!to) return;
  const db = load();
  const issue = db.issues.find((i) => i.identifier === run.issue);
  if (!issue) return;
  issue.state.name = to;
  save(db);
}

// Every agent runs mock-agent.js under Electron's own Node and reads its Claude-style output.
function install() {
  domovoi.DomovoiApp = MockDomovoiApp;
  connect.signIn = async (site, names) => ({
    user: { name: 'Mock owner' },
    workspace: { id: 'mock', slug: 'mock', name: 'Mock workspace' },
    agents: names.map((name) => ({ agent: { name }, key: name })),
  });
  const parser = AGENTS.claude.parser;
  for (const agent of Object.values(AGENTS)) {
    Object.assign(agent, {
      defaultBin: AGENT_SCRIPT,
      models: async () => ['mock-fast', 'mock-smart'],
      command: ({ prompt }) => ({ bin: process.execPath, args: [AGENT_SCRIPT], stdin: prompt, env: { ELECTRON_RUN_AS_NODE: '1' } }),
      parser,
    });
  }
}

module.exports = { install, afterRun };
