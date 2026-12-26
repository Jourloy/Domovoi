// How agents work is set on the site, by ids (docs/api.md, "How agents work"). Here it becomes what the runner reads, by names,
// and the settings that older versions kept on this computer become the site's first ones.
const AGENTS = require('./agents');
const pauses = require('./pauses');

const IDS = Object.keys(AGENTS);

// Nothing read from the site yet.
const NOTHING = {
  paused: false, // everything here, by the pause of this computer or of the whole workspace
  pausedHere: false, // this computer alone, by the button of the app
  pauses: [], // pauses.resolve()
  maxParallel: 1,
  limitPerProject: false,
  maxPerProject: 1,
  limitRunsPerDay: false,
  maxRunsPerDay: 1,
  maxHeavy: 1,
  heavyAuto: false,
  heavyMinutes: 60,
  memoryGuard: false,
  afterTesting: '',
  agents: {},
  computer: '', // what this computer is called on the site
  projects: {}, // name → { id, enabled, build, elsewhere: the computer whose agents work in it, '' for this one, shared: with other computers,
  // helps: another one comes first there, pushMain: see mainline.js }
  path: [], // the common path of an issue, its steps by names
  paths: {}, // project name → the steps of the path it follows
};

// mine: agent → its user id on the site, for the agents this app has keys of.
function resolve(automation, workspace, mine) {
  const a = automation;
  const status = (id) => workspace.statuses.find((s) => s.id === id)?.name ?? '';
  const agent = (user) => IDS.find((id) => mine[id] && mine[id] === user) ?? '';
  // In `from` the agent does `kind`, then moves the issue to `to`; a step of another computer's agent has none here.
  // who: the step is for somebody of the team (performer: whoever the issue is for), not for a named agent.
  const step = (x) => ({
    kind: x.kind, from: status(x.statusId), agent: agent(x.agentId), ...(x.who && { who: x.who }), members: (x.memberIds ?? []).map(agent).filter(Boolean),
    progress: status(x.progressId), progressId: x.progressId ?? null, to: status(x.toId),
  });
  const path = (a.path ?? []).map(step);
  // A site with one computer says nothing of it.
  const first = (project) => a.projectComputers?.[project] ?? a.computerId;
  const elsewhere = (project) => (!a.projects.includes(project) && first(project) !== a.computer?.id && a.computers?.find((c) => c.id === first(project))?.name) || '';
  const shared = (project) => Boolean(a.projectHelpers?.[project]?.length);
  const here = a.computer?.pausedAt; // a site before it pauses all computers together
  // Each agent has a status of its own; a site before that has one for whoever an issue is for.
  const work = (id) => path.find((x) => x.kind === 'work' && x.agent === id) ?? path.find((x) => x.who === 'performer');
  return {
    paused: a.paused,
    pausedHere: here === undefined ? a.paused : here !== null,
    pauses: pauses.resolve(a.pauses ?? (a.paused ? [{ id: 'all' }] : []), workspace), // a site before them has only `paused`
    maxParallel: a.maxParallel,
    limitPerProject: a.maxPerProject !== null,
    maxPerProject: a.maxPerProject ?? 1,
    limitRunsPerDay: a.maxRunsPerDay !== null,
    maxRunsPerDay: a.maxRunsPerDay ?? 1,
    maxHeavy: a.maxHeavy ?? 1, // a site before it has none
    heavyAuto: a.heavyAuto ?? false,
    heavyMinutes: a.heavyMinutes ?? 60,
    memoryGuard: a.memoryGuard ?? false,
    afterTesting: path.find((x) => x.kind === 'work')?.to ?? '',
    agents: Object.fromEntries(
      a.agents.filter((x) => agent(x.id)).map((x) => {
        const { modes, efforts } = AGENTS[agent(x.id)];
        // The first mode is the default one; one this version does not know is not passed on either.
        const mode = Object.hasOwn(modes, x.mode) ? x.mode : Object.keys(modes)[0];
        return [agent(x.id), { enabled: x.enabled, workStatus: work(agent(x.id))?.from ?? '', model: x.model, effort: efforts.includes(x.effort) ? x.effort : '', mode, fallback: agent(x.fallbackId) }];
      }),
    ),
    computer: a.computer?.name ?? '',
    projects: Object.fromEntries(workspace.projects.map((p) => [p.name, { id: p.id, enabled: a.projects.includes(p.id), elsewhere: elsewhere(p.id), shared: shared(p.id), helps: shared(p.id) && first(p.id) !== a.computer?.id, pushMain: Boolean(a.pushMain?.includes(p.id)), build: p.build?.stage,
      brief: { description: p.description, type: p.type, platforms: p.platforms, engine: p.engine, framework: p.framework, languages: p.languages } }])),
    path,
    paths: Object.fromEntries(workspace.projects.map((p) => [p.name, a.projectPaths?.[p.id]?.map(step) ?? path])),
  };
}

// s: the settings file, with whatever an older version has left there.
function initial(s, workspace, mine) {
  const status = (name) => workspace.statuses.find((x) => x.name.toLowerCase() === name?.toLowerCase())?.id ?? null;
  const last = (type) => workspace.statuses.findLast((x) => x.type === type)?.id;
  const name = (value) => (/^([\w.:/[\]@][\w.:/[\]@-]{0,99})?$/.test(value ?? '') ? (value ?? '') : ''); // what the site takes
  const older = { groom: { agent: 'claude', from: 'Backlog', to: 'Todo' }, council: { status: '', members: [] }, maxParallel: 2, limitRunsPerDay: true, maxRunsPerDay: 20, ...s };
  const groom = { agentId: mine[older.groom.agent] ?? null, fromId: status(older.groom.from), toId: status(older.groom.to) };
  const council = {
    statusId: status(older.council.status),
    summarizerId: mine[older.council.summarizer] ?? null,
    toId: status(older.council.to),
    memberIds: older.council.members.map((id) => mine[id]).filter(Boolean),
  };
  // The usual path ends with an evaluator: from the review to the first finished status, weak work back to Todo.
  const review = { agentId: groom.agentId ?? Object.values(mine)[0] ?? null, statusId: status('In Review'),
    toId: workspace.statuses.find((x) => x.type === 'completed')?.id ?? null, returnId: status('Todo') };
  if (!groom.fromId || !groom.toId) groom.agentId = null;
  if (!review.statusId || !review.toId || !review.returnId) review.agentId = null;
  if (!council.summarizerId || !council.toId || !council.memberIds.length) council.statusId = null;
  // Nothing left by an older version: the lead writes issues up, whoever an issue is for does it, and a checker, once there
  // is one, looks at it. A site before the team takes the named agent instead.
  const lead = groom.agentId ?? Object.values(mine)[0];
  const [backlog, todo, progress, check, done] = ['Backlog', 'Todo', 'In Progress', 'In Review', 'Done'].map(status);
  const fresh = !s.groom && !s.council && !s.afterTesting && lead && backlog && todo && progress && check && done;
  const step = (kind, who, statusId, toId, more) => ({ kind, who, agentId: lead, statusId, toId, ...more });
  const path = fresh && [step('groom', 'lead', backlog, todo), step('work', 'performer', todo, check, { progressId: progress }), step('review', 'checker', check, done, { returnId: todo })];
  const within = (n, max) => Math.min(max, Math.max(1, Math.round(n) || 1));
  return {
    paused: Boolean(older.paused),
    maxParallel: within(older.maxParallel, 10),
    maxPerProject: older.limitPerProject ? within(older.maxPerProject, 10) : null,
    maxRunsPerDay: older.limitRunsPerDay ? within(older.maxRunsPerDay, 500) : null,
    afterTestingId: status(older.afterTesting ?? 'In Review') ?? last('started') ?? last('completed'),
    agents: IDS.filter((id) => mine[id]).map((id) => {
      const a = s.agents[id];
      return { id: mine[id], enabled: a.enabled ?? true, statusId: status(a.workStatus), model: name(a.model), effort: name(a.effort), mode: name(a.mode) };
    }),
    projects: workspace.projects.filter((p) => s.projects?.[p.name]?.enabled).map((p) => p.id),
    groom,
    council,
    review,
    ...(path && { path, leadId: lead }),
  };
}

// What the owner chose the project to be made with, as a paragraph of the system prompt of every run in it; empty when nothing is
// chosen. The site has the same fields in a single issue (project.stack), for agents in sessions of their own.
function stackText(name, brief) {
  if (!brief) return '';
  const game = brief.type === 'game';
  const software = brief.type === 'app' || brief.type === 'site';
  const parts = [
    brief.type && brief.type !== 'other' && `type ${brief.type}`,
    game && brief.engine && `engine ${brief.engine}`,
    software && brief.framework && `framework ${brief.framework}`,
    brief.languages?.length && `languages ${brief.languages.join(', ')}`,
    game && brief.platforms?.length && `platforms ${brief.platforms.join(', ')}`,
  ].filter(Boolean);
  if (!parts.length) return '';
  return `The owner chose what the ${name} project is made with: ${parts.join('; ')}. Build with it. If the project's files or the issue contradict it, ask the owner on the issue instead of switching on your own.`;
}

module.exports = { NOTHING, resolve, initial, stackText };
