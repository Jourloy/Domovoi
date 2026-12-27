// The Domovoi site's REST API with an agent key: the agent is a member of one workspace and acts
// under its own name. The key does not expire until the owner revokes it on the site.
const { t } = require('./ui/language');

const FEED_PAGE = 200; // the comment feed gives at most this many at a time
const LEASE_MS = 20_000;
const RULES_MS = 10_000; // a session of the owner's own waits for them as it begins
const SILENCE_MS = 60_000; // the site writes to the stream of changes every 20 seconds: a silent one is a lost connection
// Where agents work on a video, an article, a deal or a 3D model; the rest is done by people.
const ANIMATION = ['finding', 'motion_references', 'animating', 'saving_animation'];
const STAGES = { build: ['analysis', 'references', 'planning', 'worker', 'building', 'review', 'demo'], video: ['brief', 'brief_review', 'production', 'video_check', 'localization'], article: ['research', 'plan', 'writing', 'check', 'pictures', 'localization'], deal: ['new'], model: ['brief', 'references', 'asset_plan', 'planning', 'modeling', 'model_check', 'saving', ...ANIMATION] };
// Between planning and modeling several agents work at once, each on a part of its own.
const PARTS = 'parts';

// The blockers of an issue that are still open; an older site sends none.
const waitsFor = (issue) => (issue.blockedBy ?? []).filter((b) => !['completed', 'canceled'].includes(b.status.type)).map((b) => b.identifier);

// What this app needs from the server, `API` in `backend/src/workspaces.rs`. Our site is updated before the app; a server
// of the owner's own may be older. Raise both when the app cannot work with an older server.
const API = 1;

class DomovoiApp {
  constructor(site, key) {
    this.site = site.replace(/\/+$/, '');
    this.key = key;
    this.slug = null; // the key's workspace, learnt from viewer()
  }

  async request(method, path, body, signal) {
    const res = await fetch(`${this.site}/api/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${this.key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal,
    });
    const json = res.status === 204 ? null : await res.json().catch(() => null);
    // details: what exactly does not fit, for the agent to put right.
    if (!res.ok) throw Object.assign(new Error([json?.message ?? `Domovoi answered ${res.status}`, json?.details].filter(Boolean).join(' ')), { status: res.status });
    return json;
  }

  async ws(path) {
    if (!this.slug) await this.viewer();
    return `/workspaces/${this.slug}${path}`;
  }

  issueUrl(identifier) {
    return `${this.site}/w/${this.slug}/issue/${identifier}`;
  }

  async viewer() {
    const { user, workspaces, api = 1 } = await this.request('GET', '/me');
    if (api < API) throw new Error(t('The server {site} is older than this app. Update the server in the settings of its site', { site: this.site }));
    if (!workspaces.length) throw new Error(t('The key belongs to no workspace: it was revoked or the agent turned off'));
    this.slug = workspaces[0].slug;
    return { id: user.id, name: user.name };
  }

  // Of a server of the owner's own; our site and older servers name none.
  async version() {
    return (await this.request('GET', '/me')).version ?? null;
  }

  // Signing out: the key stops working on the site.
  async revoke() {
    await this.request('DELETE', '/me/key');
  }

  // Tells which computer holds this key: the site gives each one the projects of its own.
  async register(computer) {
    try {
      await this.request('POST', await this.ws('/computers'), computer);
    } catch (error) {
      if (error.status !== 404 && error.status !== 405) throw error; // older API
    }
  }

  // The workspace's statuses in position order, and its projects.
  async workspace() {
    const { statuses, projects } = await this.request('GET', await this.ws(''));
    return { statuses, projects };
  }

  // How agents work here, as set on the site; null until somebody has set it. Its projects are those of this computer;
  // computer: this one as the site knows it, computers: all of them.
  async automation() {
    const { automation, criteria, computer, computers } = await this.request('GET', await this.ws('/automation'));
    this.criteria = criteria;
    return automation && { ...automation, computer, computers };
  }

  // The owner's rules for agents on this computer, as the site puts them together; those of the project too when it is named,
  // and what the role the agent works in is told, with the team it may give work to: the id of a role, lead, or '' for none.
  async rules(project, role) {
    return (await this.told(project, role)).text;
  }

  // Only what the owner has told the role; '' from a site without the team.
  async craft(project, role) {
    return (await this.told(project, role)).role ?? '';
  }

  async told(project, role) {
    const query = new URLSearchParams({ ...(project && { project }), ...(role !== undefined && { role }) }).toString();
    try {
      return await this.request('GET', await this.ws(`/rules/text${query && `?${query}`}`), undefined, AbortSignal.timeout(RULES_MS));
    } catch (error) {
      if (error.status === 404) return { text: '' }; // older API
      throw error;
    }
  }

  // An agent key can only do this while there are no settings yet.
  async setAutomation(input) {
    return (await this.request('PUT', await this.ws('/automation'), input)).automation;
  }

  async pause(paused) {
    await this.request('PUT', await this.ws('/automation/paused'), { paused });
  }

  // What this computer has got, for the site to show.
  async report(report) {
    await this.request('PUT', await this.ws('/computer'), report);
  }

  // Which issues other computers work on, and what has been done on those of this one (leases.js); null: an older API.
  async leases() {
    try {
      return await this.lease('GET', '');
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }

  async takeLease(input) {
    return this.lease('POST', '', input);
  }

  // Resolves to those this computer still has.
  async keepLeases(leases) {
    return (await this.lease('PUT', '', { leases })).kept;
  }

  async giveLease(input) {
    await this.lease('POST', '/release', input);
  }

  // The order all computers take the queue in.
  async reorder(order) {
    try {
      await this.request('PUT', await this.ws('/queue'), { order });
    } catch (error) {
      if (error.status !== 404) throw error; // older API: the order stays on this computer
    }
  }

  // Not for longer than the time left to stop the agents when the site is away.
  async lease(method, path, body) {
    return this.request(method, await this.ws(`/leases${path}`), body, AbortSignal.timeout(LEASE_MS));
  }

  // The targets of releases this computer has to build now (shipping.js).
  async shipments() {
    try {
      return (await this.request('GET', await this.ws('/shipments/queue'))).targets;
    } catch (error) {
      if (error.status === 404) return []; // older API
      throw error;
    }
  }

  // How far a target has got. 409: it was stopped on the site or is tried anew.
  async shipped({ id, attempt }, progress) {
    await this.request('PUT', await this.ws(`/shipments/targets/${id}`), { attempt, ...progress });
  }

  // Test builds this computer may make, has to hand over and is to get (test-builds.js, parcels.js).
  async testBuilds() {
    try {
      return await this.request('GET', await this.ws('/test-builds/queue'));
    } catch (error) {
      if (error.status === 404) return { builds: [], sends: [], receives: [] }; // older API
      throw error;
    }
  }

  // How far a build has got. 409: it was stopped on the site or another computer has it.
  async testBuilt(id, progress) {
    await this.request('PUT', await this.ws(`/test-builds/${id}`), progress);
  }

  // Where this computer waits for the result and how much of it has come.
  async testBuildCopy(id, state) {
    await this.request('PUT', await this.ws(`/test-builds/${id}/copy`), state);
  }

  // Why the result has not got to a computer.
  async testBuildTrouble(id, computer, note) {
    await this.request('PUT', await this.ws(`/test-builds/${id}/copies/${computer}`), { note });
  }

  // The branches of a project as its folder here has them (branches.js).
  async branches(project, report) {
    try {
      await this.request('PUT', await this.ws(`/projects/${project}/branches`), report);
    } catch (error) {
      if (error.status !== 404 && error.status !== 405) throw error; // older API
    }
  }

  // What this computer is doing now, for an open page "Now": whether to go on, and the owner's commands.
  async live(state) {
    return this.request('PUT', await this.ws('/computer/live'), state);
  }

  // How loaded this computer was, a point a minute (pulse.js).
  async pulse(points) {
    await this.request('PUT', await this.ws('/computer/pulse'), { points });
  }

  // Ended runs of this agent, for the site's statistics; a run sent again is skipped there.
  async runs(runs) {
    await this.request('POST', await this.ws('/runs'), { runs });
  }

  async analysisQueue() {
    try {
      return (await this.request('GET', await this.ws('/analyses/queue?market=true&decision=true&optionalDomain=true&attachments=true&agents=true'))).jobs;
    } catch (error) {
      if (error.status === 404) return []; // older API
      throw error;
    }
  }

  async missingAnalyses(ids) {
    try {
      return await this.request('POST', await this.ws('/analyses/missing'), ids);
    } catch (error) {
      if (error.status === 404 || error.status === 405) return []; // older API
      throw error;
    }
  }

  async claimAnalysis({ id, stage }) {
    return this.request('POST', await this.ws(`/analyses/${id}/claim`), { stage });
  }

  // later: there is no result because the agent could not work now; the attempt does not count.
  async submitAnalysis({ id, stage }, claim, result, later = false) {
    return this.request('POST', await this.ws(`/analyses/${id}/result`), { stage, claim, result, later });
  }

  async issues(projects, states) {
    // An empty filter means "any" to the API, and nothing here.
    if (!projects.length || !states.length) return [];
    const query = new URLSearchParams({ measurements: true });
    for (const p of projects) query.append('project', p);
    for (const s of states) query.append('status', s);
    const { issues } = await this.request('GET', `${await this.ws('/issues')}?${query}`);
    const rank = (p) => (p === 0 ? 5 : p); // 0 = no priority, 1 = urgent … 4 = low
    return issues
      .map((i) => this.queued(i))
      .sort((a, b) => rank(a.priority) - rank(b.priority) || a.createdAt.localeCompare(b.createdAt));
  }

  // What the queue is made from.
  queued(i) {
    return { identifier: i.identifier, title: i.title, url: this.issueUrl(i.identifier), priority: i.priority, createdAt: i.createdAt, updatedAt: i.updatedAt, state: { name: i.status.name }, project: { name: i.project?.name },
      kind: i.kind, postStage: i.postStage ?? null, light: i.light, evaluateProject: i.evaluateProject, measure: i.measure, focused: Boolean(i.evaluateProject && i.description.trim()), assignee: i.assignee?.id, asks: Boolean(i.questionId),
      performers: i.performers ?? [], blockedBy: waitsFor(i) };
  }

  // Videos or 3D models (kind) at a stage where an agent can work, planned videos first. assignee: who answers for the
  // stage; runsOn: the model the project wants it to run on there. A 3D model made in parts comes once per unfinished part.
  async staged(kind, projects) {
    if (!projects.length) return [];
    const query = new URLSearchParams();
    for (const p of projects) query.append('project', p);
    for (const stage of [...STAGES[kind], ...(kind === 'model' ? [PARTS] : [])]) query.append('stage', stage);
    const { [`${kind}s`]: list } = await this.request('GET', `${await this.ws(`/${kind}s`)}?${query}`).catch((error) => {
      if (['article', 'deal'].includes(kind) && error.status === 404) return { [`${kind}s`]: [] }; // older API
      throw error;
    });
    return list.flatMap((v) => {
      const url = kind === 'build' ? `${this.site}/w/${this.slug}/projects/${v.project.id}` : this.issueUrl(v.identifier);
      const now = { kind, automatic: v.automatic, inSet: Boolean(v.setIdentifier), identifier: v.identifier, title: v.title, url, updatedAt: v.updatedAt, stage: v.stage, stageAt: v.stageAt, pictures: v.pictures, taskIndex: v.taskIndex, assignee: v.assignee?.id, runsOn: v.agentModel, role: v.role?.id, asks: Boolean(v.questionId), project: { name: v.project.name }, blockedBy: waitsFor(v) };
      if (v.isSet) return { ...now, isSet: true };
      if (v.stage !== PARTS) return now;
      return v.parts.filter((p) => !p.doneAt).map((p) => ({ ...now, part: p.number, title: `${v.title}: ${p.title}`, assignee: p.assignee?.id, runsOn: p.model, role: 'modeller' }));
    });
  }

  // Where the video or the 3D model is now: its stage and since when, who answers for it, and whether it waits for the owner.
  // undoneAt: when a person last took a decision of theirs back; parts: numbers of the finished ones. Only of a 3D model, the first of an article too.
  async stageOf(kind, identifier) {
    const { [kind]: now } = await this.request('GET', await this.ws(`/${kind}s/${identifier}`));
    return { stage: now.stage, stageAt: now.stageAt, assignee: now.assignee?.id, asks: Boolean(now.questionId), undoneAt: now.undoneAt, parts: now.parts?.filter((p) => p.doneAt).map((p) => p.number) };
  }

  async issue(identifier) {
    return (await this.request('GET', await this.ws(`/issues/${identifier}`))).issue;
  }

  // Team discussion leaves this timestamp alone so it cannot trigger a retry.
  async updatedAt(identifier) {
    return (await this.issue(identifier)).updatedAt;
  }

  // statusId: where the issue goes as the assignee takes it; none — it stays.
  async assign(identifier, userId, statusId) {
    await this.request('PATCH', await this.ws(`/issues/${identifier}`), { assigneeId: userId, ...(statusId && { statusId }) });
  }

  // Not a light issue: it waits for an ordinary place in the queue.
  async usual(identifier) {
    await this.request('PATCH', await this.ws(`/issues/${identifier}`), { light: false });
  }

  async evaluate(identifier, { kind, updatedAt, scores }) {
    return this.request('POST', await this.ws(`/issues/${identifier}/evaluation`), { kind, updatedAt, scores });
  }

  // question: the issue waits for an answer from people until somebody replies; retry: only to be started again, for which
  // the site has a button. Resolves to the comment's id.
  async comment(identifier, body, question = false, retry = false) {
    const { comment } = await this.request('POST', await this.ws(`/issues/${identifier}/comments`), { body, question, retry });
    return comment.id;
  }

  // What was asked on the issue needs no answer any more.
  async dropQuestion(identifier) {
    await this.request('DELETE', await this.ws(`/issues/${identifier}/question`));
  }

  // Puts a label on the issue (on) or takes it off. Labels are the workspace's; a new name makes a new label.
  async label(identifier, name, on) {
    if (on) return void (await this.request('POST', await this.ws(`/issues/${identifier}/labels`), { name }));
    const { issue } = await this.request('GET', await this.ws(`/issues/${identifier}`));
    const has = issue.labels.find((l) => l.name.toLowerCase() === name.toLowerCase());
    if (has) await this.request('DELETE', await this.ws(`/issues/${identifier}/labels/${has.id}`));
  }

  // Calls onChange when issues or comments of the workspace change, and once on connecting, for what changed before;
  // onRelease when a new version of this app is published, onWatch when somebody on the site looks at this computer.
  // Resolves when the site ends the stream, which it does every ten minutes; rejects when the connection fails or signal aborts it.
  async changes(onChange, signal, onRelease, onWatch) {
    const silence = new AbortController();
    const abort = () => silence.abort(new Error('The stream of changes went silent'));
    let timer = setTimeout(abort, SILENCE_MS);
    try {
      const res = await fetch(`${this.site}/api/v1${await this.ws('/events')}`, {
        headers: { Authorization: `Bearer ${this.key}` },
        signal: AbortSignal.any([signal, silence.signal]),
      });
      if (!res.ok) throw new Error(`Domovoi answered ${res.status}`);
      let buffer = '';
      for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
        clearTimeout(timer);
        timer = setTimeout(abort, SILENCE_MS);
        const events = (buffer + chunk).split('\n\n');
        buffer = events.pop();
        const data = events.filter((e) => e.startsWith('data:'));
        if (data.includes('data: release')) onRelease();
        if (data.includes('data: computer')) onWatch();
        if (data.some((e) => e !== 'data: release' && e !== 'data: computer')) onChange();
      }
    } finally {
      clearTimeout(timer);
    }
  }

  // Comments newer than since, oldest first, in the shape the runner reads.
  async comments(projects, since) {
    if (!projects.length) return [];
    const all = [];
    for (;;) {
      const query = new URLSearchParams({ since });
      for (const p of projects) query.append('project', p);
      const { comments } = await this.request('GET', `${await this.ws('/comments')}?${query}`);
      for (const c of comments) {
        all.push({
          id: c.id,
          body: c.body,
          mentions: c.mentions, // the agents the comment calls: the site reads the text, not the app
          createdAt: c.createdAt,
          user: { id: c.author.id, app: c.author.kind === 'app' },
          parent: c.parent && { id: c.parent.id, user: { id: c.parent.author.id } },
          issue: { identifier: c.issue.identifier, title: c.issue.title, url: this.issueUrl(c.issue.identifier), state: { name: c.issue.status.name }, project: { name: c.issue.project?.name }, video: c.issue.video, article: c.issue.article, deal: c.issue.deal, model: c.issue.model, build: c.issue.build, evaluateProject: c.issue.evaluateProject, light: c.issue.light },
        });
      }
      if (comments.length < FEED_PAGE) return all;
      since = comments.at(-1).createdAt;
    }
  }
}

module.exports = { DomovoiApp, STAGES, PARTS, ANIMATION };
