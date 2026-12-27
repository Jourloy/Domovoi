// Pauses set on the site (docs/api.md, "How agents work"): of everything, of a project, of a kind of work or of one issue.
// A job a pause covers waits in the queue; with `stop` a run started before the pause ends at once.
const issueOf = (id) => id.split('#')[0];

// The longest a timer may wait: setTimeout takes no more.
const LONGEST_MS = 2 ** 31 - 1;

// From the site's form to what jobs are matched with: the project by name, times in milliseconds.
function resolve(list, workspace) {
  return (list ?? []).map((p) => ({
    id: p.id,
    project: p.projectId ? (workspace.projects.find((x) => x.id === p.projectId)?.name ?? null) : null,
    work: p.work ?? null,
    issue: p.issue?.identifier ?? null,
    stop: Boolean(p.stop),
    until: p.until ? Date.parse(p.until) : null,
    at: Date.parse(p.createdAt),
  }));
}

// The models of a set or of a game build, and the set itself, are assets.
function assetsOf(staged) {
  return staged.filter((v) => v.kind === 'model' && (v.automatic || v.isSet || v.inSet)).map((v) => v.identifier);
}

// The kind of work a job is, as pauses name them. assets: the identifiers of assets.
function workOf(job, assets) {
  if (job.kind === 'analysis') return 'analyses';
  if (job.staged === 'video') return 'videos';
  if (job.staged === 'article') return 'articles';
  if (job.staged === 'build') return 'builds';
  if (job.staged === 'model') return assets.has(issueOf(job.id)) ? 'assets' : 'models';
  return 'issues';
}

// The first pause in force that covers the job, if any.
function covering(pauses, job, assets, now = Date.now()) {
  return pauses.find((p) => {
    if (p.until !== null && p.until <= now) return false;
    if (p.project) return p.project === job.project;
    if (p.work) return p.work === workOf(job, assets);
    if (p.issue) return p.issue === issueOf(job.id);
    return true;
  });
}

// How long until the next pause ends, or null when none has an end.
function untilNextEnd(pauses, now = Date.now()) {
  const ends = pauses.map((p) => p.until).filter((t) => t !== null && t > now);
  return ends.length ? Math.min(Math.min(...ends) - now, LONGEST_MS) : null;
}

module.exports = { resolve, assetsOf, workOf, covering, untilNextEnd };
