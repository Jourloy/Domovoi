const $ = (s) => document.querySelector(s);
const api = window.domovoi;

// The language is chosen before the page loads and does not change while it is open: main.js loads it anew then.
speak(window.language.code, window.language.texts);
document.documentElement.lang = window.language.code;
document.querySelectorAll('[data-t]').forEach((el) => (el.innerHTML = t(el.innerHTML)));
// The tags inside a text belong to its key, so the slab in a heading becomes a figure of the cast only now.
document.querySelectorAll('h1 span').forEach((el) => Object.assign(el.dataset, { a00Cast: 'foil', a00CastRadius: '12' }));
for (const name of ['aria-label', 'placeholder']) document.querySelectorAll(`[${name}]`).forEach((el) => el.setAttribute(name, t(el.getAttribute(name))));

const KIND = { check: t('load check'), work: t('work'), groom: t('grooming'), comment: t('comment'), council: t('council'), summary: t('council summary'), video: t('video'), article: t('article'), deal: t('request'), model: t('3D model'), build: t('project'), evaluation: t('evaluation'), analysis: t('analysis'), measure: t('measurement') };
let snap = null;
let runs = [];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const tenths = (n) => n.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const tokens = (n) => (n >= 1e6 ? t('{number}M', { number: tenths(n / 1e6) }) : n >= 1e3 ? t('{number}k', { number: Math.round(n / 1e3) }) : String(n ?? 0));
const minutes = (ms) => (ms < 60000 ? t('{number} s', { number: Math.max(1, Math.round(ms / 1000)) }) : t('{number} min', { number: Math.round(ms / 60000) }));
const when = (ts) => new Date(ts).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const soon = (ts) => (new Date(ts).toDateString() === new Date().toDateString() ? new Date(ts).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : when(ts));
const agentName = (id) => snap?.agents[id]?.name ?? id;
// The attributes of a figure of the cast (cast.js). By its name it stays itself when its element is drawn anew.
const cast = (material, options = {}) => [`data-a00-cast="${material}"`, ...Object.entries(options).map(([key, value]) => `data-a00-cast-${key}="${esc(value)}"`)].join(' ');
const button = (name, material = 'paper') => cast(material, { radius: 8, name });

// One figure of colour that glides between elements: the open section, the row under the pointer. Without an element it goes away.
function glide(el, name, options = { radius: 8, mode: 'plain' }) {
  document.querySelectorAll(`[data-a00-cast-name="${name}"]`).forEach((old) => {
    if (old !== el) for (const key of ['', '-name', ...Object.keys(options).map((o) => `-${o}`)]) old.removeAttribute(`data-a00-cast${key}`);
  });
  if (!el || el.dataset.a00CastName === name) return;
  for (const [key, value] of Object.entries({ '': 'foil', '-name': name, ...Object.fromEntries(Object.entries(options).map(([o, v]) => [`-${o}`, v])) })) el.setAttribute(`data-a00-cast${key}`, value);
}

// The row of a list under the pointer, otherwise the one with the focus.
function glideRows(list, rows, name) {
  const focused = () => (list.contains(document.activeElement) ? document.activeElement.closest(rows) : null);
  list.addEventListener('mouseover', (e) => glide(e.target.closest(rows) ?? focused(), name));
  list.addEventListener('mouseleave', () => glide(focused(), name));
  list.addEventListener('focusin', (e) => glide(e.target.closest(rows), name));
  list.addEventListener('focusout', () => setTimeout(() => !list.matches(':hover') && glide(focused(), name)));
}

const agentLabel = (id, size) => agentMark(id, size) + esc(agentName(id));

function notice(text, error = false) {
  const n = $('#notice');
  n.textContent = text;
  n.className = error ? 'notice error' : 'notice';
  n.hidden = !text;
  if (text && !error) setTimeout(() => (n.hidden = true), 4000);
}

function route() {
  const id = location.hash.slice(1) || 'overview';
  document.querySelectorAll('.page').forEach((p) => (p.hidden = p.id !== id));
  window.scrollTo(0, 0); // the hash also names the section, so the browser would scroll to it
  document.querySelectorAll('.sidebar nav a').forEach((a) => (a.getAttribute('href') === `#${id}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  glide($('.sidebar nav a[aria-current]'), 'section', { radius: 12 });
  if (id === 'projects' || id === 'agents' || id === 'settings') renderForms();
  if (id === 'settings' && !snap.mock) localAgents();
}

const theme = $('#theme');
theme.addEventListener('change', async () => {
  try {
    await api.setTheme(theme.value);
  } catch (e) {
    theme.value = (await api.snapshot()).settings.theme;
    notice(errText(e), true);
  }
});

// Everything is drawn anew in the other language; the main process and the tray have it already.
const languages = $('#language');
for (const [code, { name }] of Object.entries(LANGUAGES)) languages.add(new Option(name, code));
languages.addEventListener('change', () => api.setLanguage(languages.value).then(() => location.reload()));

// The visual pause is local to this window and independent of the agent queue.
const motion = $('#motion');
function setMotion(paused) {
  document.documentElement.toggleAttribute('data-motion-paused', paused);
  motion.checked = paused;
}
setMotion(localStorage.getItem('domovoi-motion') === 'paused');
motion.addEventListener('change', () => {
  setMotion(motion.checked);
  localStorage.setItem('domovoi-motion', motion.checked ? 'paused' : 'run');
});

// ---------- overview ----------

function runRow(r) {
  return `<button class="run-row" data-agent="${esc(r.agent)}" data-issue="${esc(r.issue)}">
    <strong>${esc(r.issue)}</strong><span class="title">${esc(r.title)}</span>
    <span>${agentLabel(r.agent)}</span><span class="kind hide-narrow">${esc(KIND[r.kind] ?? r.kind)}</span>
    <span class="badge" data-tone="${r.ok ? 'success' : 'danger'}">${r.ok ? t('done') : t('failed')}</span>
    <span class="num hide-narrow">${t('{tokens} tokens', { tokens: tokens(r.tokens) })} · ${minutes(r.ended - r.started)}</span></button>`;
}

function renderRuns() {
  $('#all-runs').innerHTML = runs.length ? [...runs].reverse().map(runRow).join('') : empty(t('History is empty'), t('Every agent run will be listed here.'));
  $('#history-count').textContent = t('{n} run|{n} runs', { n: runs.length });
}

const empty = (title, text) => `<div class="empty-state"><h3>${title}</h3><p>${text}</p></div>`;

// What is still needed before agents can work, and whether that is done here or on the site.
function missing() {
  const s = snap.settings;
  const projects = Object.values(s.projects);
  if (!s.account) return { text: t('it needs you to sign in.') };
  if (!Object.values(snap.agents).some((a) => a.installed)) return { text: t('it needs the CLI of at least one agent.') };
  if (!projects.some((p) => p.enabled)) return { text: projects.some((p) => p.elsewhere) ? t('give this computer a project on the site.') : t('turn on a project on the site.'), site: true };
  if (!Object.values(snap.agents).some((a) => a.ready)) return { text: t('turn on an agent whose CLI is here.'), site: true };
  return null;
}

function renderStatus() {
  const s = snap.settings;
  const r = snap.runner;
  const lack = missing();
  const [text, tone] = lack
    ? [t('Needs setup'), 'warning']
    : r.error
      ? [t('Check failed'), 'warning']
      : r.shipping
        ? [t('Releasing {project}', { project: r.shipping.project }), 'success']
        : r.testing
          ? [t('Building {project}', { project: r.testing.project }), 'success']
          : s.paused
            ? [s.pausedHere ? t('Paused') : t('Paused on the site'), 'warning']
            : r.running.length
              ? [t('Working: {count}', { count: r.running.length }), 'success']
              : [t('Waiting for issues'), 'success'];
  $('#sidebar-status').textContent = text;
  $('#sidebar-status').dataset.tone = tone;
  // An agent whose subscription limit is used up; when nobody says when it resets, the agent only tries again then.
  const away = Object.entries(r.limits).map(([id, { until, known }]) => known ? t('{agent} is back at {time}', { agent: snap.agents[id].name, time: soon(until) }) : t('{agent} tries again at {time}', { agent: snap.agents[id].name, time: soon(until) }));
  // The same for its image tool: only what draws waits.
  for (const [id, { until, known }] of Object.entries(r.pictures)) away.push(known ? t('{agent} draws again at {time}', { agent: snap.agents[id].name, time: soon(until) }) : t('{agent} tries to draw again at {time}', { agent: snap.agents[id].name, time: soon(until) }));
  $('#sidebar-detail').textContent = t(r.error) || [s.limitRunsPerDay ? t('Runs today: {runs} of {limit}', { runs: r.runsToday, limit: s.maxRunsPerDay }) : t('Runs today: {runs}', { runs: r.runsToday }), ...away].join(' · ');
  $('#version').textContent = [`Domovoi ${snap.version}`, snap.mock && t('mock data'), snap.updateReady && t('update ready')].filter(Boolean).join(' · ');
  $('#dev-card').hidden = $('#setup-mock').hidden = !snap.dev;
  $('#mock-switch').checked = $('#setup-mock-switch').checked = snap.mock;
  $('#pause').textContent = s.pausedHere ? t('Resume') : t('Pause');
  $('#pause').dataset.a00Cast = s.pausedHere ? 'foil' : 'paper';
  $('#setup-banner').hidden = !lack;
  $('#setup-missing').textContent = lack?.text ?? '';
  $('#open-setup').textContent = lack?.site ? t('Settings on the site ↗') : t('Set up');
  document.querySelectorAll('[data-site-settings]').forEach((b) => (b.hidden = !snap.settingsUrl));
  // With automatic updates on, a downloaded one stops the agents from taking new issues until it is installed.
  const busy = r.running.length > 0 || Boolean(r.shipping);
  const alone = snap.ownServer ? snap.updateWanted : s.autoUpdate;
  const next = !busy ? (alone ? t('Restarting.') : '') : alone ? t('New issues wait: the app restarts once the agents working now finish.') : t('Restart it once the agents working now finish.');
  // On a server of the owner's own the app is offered the version of the server and downloads it only when told to.
  const offered = !snap.updateReady && snap.updateOffered;
  $('#update-banner').hidden = !snap.updateReady && !offered;
  $('#update-text').textContent = offered
    ? `${t('Your server runs Domovoi {offered}, this app is {version}.', { offered, version: snap.version })} ${snap.updateWanted ? t('Downloading.') : t('Update the app?')}`
    : `${t('Domovoi {version} is downloaded.', { version: snap.updateVersion })} ${next}`.trim();
  $('#install-update').textContent = offered ? t('Update') : t('Restart now');
  $('#install-update').hidden = offered ? snap.updateWanted : alone || busy;
}

const openLogs = new Set(); // the runs whose log is unfolded

function renderRunning() {
  const list = snap.runner.running;
  for (const id of openLogs) if (!list.some((j) => j.id === id)) openLogs.delete(id);
  $('#running').innerHTML = list.length
    ? list
        .map((j) => {
          const open = openLogs.has(j.id);
          const waits = j.heavy === 'waits';
          // An agent at work holds its issue: they are cast together.
          const figure = (part, options) => cast(waits ? 'paper' : 'foil', { name: `${part} ${j.id}`, group: waits ? `${part} ${j.id}` : `run ${j.id}`, mode: 'sticky', ...options });
          return `<section class="run${open ? ' open' : ''}${waits ? ' waiting' : ''}" data-issue="${esc(j.id)}" aria-label="${esc(j.id)}">
          <span class="worker" ${figure('worker', { radius: 36 })}>${agentMark(j.agent)}</span>
          <div class="window" ${figure('window', { radius: 8 })}>
            <div class="window-bar"><span class="window-title">${esc(j.id)}</span><span class="window-aside">${esc(agentName(j.agent))} · ${esc(KIND[j.kind] ?? j.kind)}${j.light && j.kind !== 'check' ? ` · ${t('light')}` : ''}</span></div>
            <p class="live-title">${esc(j.title)}</p>${waits ? `<div class="live-meta">${t('waits for a heavy slot')}</div>` : ''}
            <div class="live-actions"><button class="text-button" data-log aria-expanded="${open}">${open ? t('Hide log') : t('Show log')}</button><button class="text-button" data-url="${esc(j.url)}">Domovoi ↗</button><span class="live-stop">${j.wrapUp && !j.stopped ? `<button class="button secondary small" ${button(`wrap-up ${j.id}`)} data-wrap-up="${esc(j.id)}"${j.wrapUp === 'asked' ? ' disabled' : ''}>${j.wrapUp === 'asked' ? t('Wrapping up') : t('Wrap up')}</button>` : ''}<button class="button secondary small" ${button(`stop ${j.id}`)} data-stop="${esc(j.id)}">${t('Stop')}</button></span></div>
            <pre${open ? '' : ' hidden'}>${esc(j.lines.join('\n'))}</pre></div></section>`;
        })
        .join('')
    : `<div class="empty-state" ${cast('paper', { radius: 12, name: 'nobody' })}><h3>${t('Nobody is working right now')}</h3><p>${t('An agent takes an issue as soon as one waits for it on the site.')}</p></div>`;
  document.querySelectorAll('.run pre').forEach((p) => (p.scrollTop = p.scrollHeight));
}

// What a person may try here, and what is still on its way from another computer.
function renderBuilds() {
  const { builds, coming } = snap.runner.parcels;
  $('#builds-window').hidden = !builds.length && !coming.length;
  const card = (b, meta, actions) => `<section class="build" aria-label="${esc(b.project)}, ${esc(b.name)}">
          <p class="live-title">${esc(b.project)} · ${esc(b.name)} <code>${esc(b.issues.join(', '))}</code></p>
          <div class="live-meta">${esc(meta)}</div><div class="live-actions">${actions}</div></section>`;
  const way = (b) => t(b.note) || (b.placing ? t('Unpacking') : b.received ? t('{received} of {size} from {computer}', { received: gb(b.received), size: gb(b.size), computer: b.from }) : b.online ? t('Waiting for {computer}', { computer: b.from }) : t('{computer} is offline: the build comes when it is back', { computer: b.from }));
  $('#builds').innerHTML =
    coming.map((b) => card(b, way(b), '')).join('') +
    builds.map((b) => card(b, `${b.commit.slice(0, 7)} · ${soon(b.at)}`, `<button class="button primary small" ${button(`open ${b.id}`, 'ink')} data-open-build="${esc(b.id)}">${t('Open')}</button><button class="text-button" data-show-build="${esc(b.id)}">${t('Show folder')}</button>`)).join('');
}

function toggleLog(card) {
  const open = card.classList.toggle('open');
  if (open) openLogs.add(card.dataset.issue);
  else openLogs.delete(card.dataset.issue);
  const button = card.querySelector('[data-log]');
  button.textContent = open ? t('Hide log') : t('Show log');
  button.setAttribute('aria-expanded', open);
  const pre = card.querySelector('pre');
  pre.hidden = !open;
  pre.scrollTop = pre.scrollHeight;
}

// ---------- this computer: the slots for heavy programs (docs/heavy-queue.md) and its load ----------

const HISTORY = 30; // readings kept, two seconds apart: a minute
const readings = { cpu: [], gpu: [], memory: [] };
const gb = (bytes) => t('{size} GB', { size: tenths(bytes / 1024 ** 3) });
// Programs that Domovoi itself names (heavy.js, copies.js).
const PROGRAM = { Build: t('Build'), 'Heavy program': t('Heavy program') };
const programName = (program) => PROGRAM[program] ?? program.replace(/\.exe$/i, '');

// A row of cells, the first `on` of them filled. Attributes of SVG: the page CSP forbids inline styles.
const cells = (count, on) => `<svg class="limit" viewBox="0 0 ${count * 4 - 1} 6" preserveAspectRatio="none" shape-rendering="crispEdges" aria-hidden="true">${Array.from({ length: count }, (_, i) => `<rect${i < on ? '' : ' class="off"'} x="${i * 4}" width="3" height="6"/>`).join('')}</svg>`;

function slotCell(places, entry, count) {
  const number = entry?.exclusive && count > 1 ? t('all slots') : places.length > 1 ? t('slots {numbers}', { numbers: places.map((p) => p + 1).join(', ') }) : t('slot {number}', { number: places[0] + 1 });
  if (!entry) return `<div class="slot free">${programIcon('free')}<div class="slot-text"><span class="slot-number">${number}</span><strong>${t('Free')}</strong></div></div>`;
  const job = snap.runner.running.find((j) => j.id === entry.run);
  const passed = Math.floor((Date.now() - entry.started) / 60000);
  const time = passed < 1 ? t('just started') : entry.limit ? t('{passed} of {limit} min', { passed, limit: entry.limit }) : t('{number} min', { number: passed });
  return `<div class="slot" ${cast('foil', { radius: 12, mode: 'plain', name: `slot ${places[0]}` })}>${programIcon(programKind(entry.program))}<div class="slot-text"><span class="slot-number">${number}</span><strong>${esc(programName(entry.program))}</strong>
    <span class="slot-issue" title="${esc(job?.title ?? entry.folder)}"><code>${esc(entry.run)}</code> ${esc(job?.title ?? entry.folder)}</span>
    <span class="slot-who">${job ? `${agentLabel(job.agent)} · ` : ''}${time}</span>${entry.limit ? cells(24, Math.ceil((passed / entry.limit) * 24)) : ''}</div></div>`;
}

function setHtml(el, html) {
  if (el.drawn !== html) el.innerHTML = el.drawn = html; // drawn only when it changed, so the icons do not start over
}

function renderSlots({ slots, most, shortOf, lowMemory, running, waiting }) {
  const taken = running.flatMap((e) => e.places);
  // There may be fewer slots by now than running programs hold.
  const count = Math.max(slots, taken.length);
  const free = Array.from({ length: count + taken.length }, (_, i) => i).filter((i) => !taken.includes(i)).slice(0, count - taken.length);
  const shown = [...running.map((e) => [e.places, e]), ...free.map((i) => [[i]])].sort(([a], [b]) => a[0] - b[0]);
  $('#slots').dataset.count = shown.length;
  setHtml($('#slots'), shown.map(([places, e]) => slotCell(places, e, count)).join(''));
  $('#slots-busy').textContent = !free.length ? (count > 1 ? t('all busy') : t('busy')) : running.length ? t('{free} of {count} free', { free: free.length, count }) : count > 1 ? t('all free') : t('free');
  $('#slots-auto').hidden = !shortOf && !lowMemory;
  const short = {
    memory: t('{slots} of {most} slots now: other programs load the memory.', { slots, most }),
    cpu: t('{slots} of {most} slots now: other programs load the processor.', { slots, most }),
    gpu: t('{slots} of {most} slots now: other programs load the graphics card.', { slots, most }),
  };
  $('#slots-auto').textContent = [short[shortOf], lowMemory && t('The next program waits for free memory.')].filter(Boolean).join(' ');
  $('#slots-waiting').hidden = !waiting.length;
  setHtml($('#slots-waiting'), `<span>${t('Waiting in line')}</span><ol>${waiting.map((e) => `<li><code>${esc(e.run)}</code> ${esc(programName(e.program))}${e.folder ? ` · ${esc(e.folder)}` : ''}${e.conflict ? t(', another build in this checkout') : slots > 1 ? (e.exclusive ? t(', needs all slots') : e.slots > 1 ? t(', needs {n} slot|, needs {n} slots', { n: e.slots }) : '') : ''}</li>`).join('')}</ol>`);
}

function loadTile(name, key, detail) {
  const list = readings[key];
  const from = HISTORY - list.length;
  const bars = Array.from({ length: HISTORY }, (_, i) => {
    const height = i < from ? 0 : Math.round(list[i - from] / 5); // 20 cells high
    return `<rect class="off" x="${i * 4}" width="3" height="20"/>${height ? `<rect x="${i * 4}" y="${20 - height}" width="3" height="${height}"/>` : ''}`;
  });
  return `<div class="load-tile"><span class="load-name">${name}</span><strong>${list.at(-1)}%</strong><span class="load-detail">${detail}</span>
    <svg class="load-history" viewBox="0 0 ${HISTORY * 4 - 1} 20" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="${t('{name} over the last minute', { name })}">${bars.join('')}</svg></div>`;
}

function renderLoad({ cpu, gpu, memory }) {
  const percent = { cpu: cpu.percent, gpu: gpu?.percent, memory: Math.round((memory.used / memory.total) * 100) };
  for (const [key, value] of Object.entries(percent)) if (value !== undefined) readings[key] = [...readings[key], value].slice(-HISTORY);
  $('#load').innerHTML = [
    loadTile(t('CPU'), 'cpu', t('{n} core|{n} cores', { n: cpu.cores })),
    gpu && loadTile(t('GPU'), 'gpu', gpu.memory === null ? '' : t('{size} of memory', { size: gb(gpu.memory) })),
    loadTile(t('RAM'), 'memory', t('{used} of {total} GB', { used: tenths(memory.used / 1024 ** 3), total: Math.round(memory.total / 1024 ** 3) }) + (memory.swap ? t(', swap {size}', { size: gb(memory.swap) }) : '')),
  ].filter(Boolean).join('');
}

let reading = false;
async function readMachine() {
  if (reading || document.hidden || $('#overview').hidden) return;
  reading = true;
  try {
    const machine = await api.machine();
    renderSlots(machine.heavy);
    renderLoad(machine);
  } finally {
    reading = false;
  }
}

// ---------- queue ----------

let queueHtml = '';
let dragged = null; // the row being dragged; the queue is not drawn again meanwhile

// What an issue waits for, as the runner worked it out.
const QUEUE_STATE = { next: [t('next'), 'success'], no_folder: [t('no folder'), 'warning'], blocked: ['', ''], agent_limit: [t('limit'), 'warning'], daily_limit: [t('daily limit'), 'warning'], project_limit: [t('project limit'), 'warning'], memory: [t('low memory'), 'warning'], waits: [t('waits'), ''] };
// Only what this computer is going to take: paused issues and those another computer has to do are on the site.
const queueHere = () => snap.runner.queue.filter((j) => !j.paused && !j.home && !j.lacks);
function renderQueue() {
  if (dragged) return;
  const s = snap.settings;
  const rows = queueHere().map((j, i) => {
    const [label, tone] = QUEUE_STATE[j.state];
    const text = j.state === 'blocked' ? t('after {issues}', { issues: esc(j.blockedBy.join(', ')) }) : label;
    return `<div class="queue-row" draggable="true" tabindex="0" data-id="${esc(j.id)}" aria-label="${i + 1}. ${esc(j.id)} ${esc(j.title)}">
      <svg class="grip" width="10" height="16" viewBox="0 0 5 8" shape-rendering="crispEdges" aria-hidden="true"><path d="M0 0h1v1H0zM3 0h1v1H3zM0 3h1v1H0zM3 3h1v1H3zM0 6h1v1H0zM3 6h1v1H3z"/></svg><span class="num" aria-hidden="true">${i + 1}</span><strong>${esc(j.id)}</strong><span class="queue-text"><span class="title">${esc(j.title)}</span>
      <span class="queue-about">${esc(j.project)} · ${agentLabel(j.agent)} · ${esc(KIND[j.kind] ?? j.kind)}${j.light && j.kind !== 'check' ? ` · ${t('light')}` : ''}</span></span>
      <span class="badge" data-tone="${tone}">${text}</span>${j.noFolder ? `<button class="text-button" data-folder="${esc(s.projects[j.project]?.id ?? '')}">${t('Set folder')}</button>` : `<button class="text-button" data-start="${esc(j.id)}">${t('Start now')}</button>`}</div>`;
  });
  const html = rows.length ? rows.join('') : empty(t('The queue is empty'), snap.runner.queue.length ? t('The other issues are paused or wait for another computer.') : t('Issues waiting for an agent show up here, in the order they will be taken.'));
  if (html === queueHtml) return;
  const focused = document.activeElement?.closest?.('.queue-row')?.dataset.id;
  $('#queue').innerHTML = queueHtml = html;
  if (focused) document.querySelector(`.queue-row[data-id="${CSS.escape(focused)}"]`)?.focus();
  queueHint();
}

// How to move rows: with the mouse, or with the arrows once a row is selected.
function queueHint() {
  const row = document.activeElement;
  $('#queue-hint').textContent = row.matches('.queue-row') ? t('↑ ↓ move {issue}', { issue: row.dataset.id }) : queueHere().length > 1 ? t('drag to reorder') : '';
}

function saveQueueOrder() {
  const ids = [...document.querySelectorAll('.queue-row')].map((row) => row.dataset.id);
  if (ids.join() !== queueHere().map((j) => j.id).join()) api.reorderQueue(ids);
}

$('#queue').addEventListener('click', (e) => {
  if (e.target.dataset.start) api.startJob(e.target.dataset.start);
  if (e.target.dataset.folder) chooseFolder(e.target.dataset.folder);
});
$('#queue').addEventListener('keydown', (e) => {
  const row = e.target;
  if (!row.matches('.queue-row')) return;
  if (e.key === 'Escape') return row.blur();
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  e.preventDefault();
  if (e.key === 'ArrowUp') row.previousElementSibling?.before(row);
  else row.nextElementSibling?.after(row);
  row.focus();
  saveQueueOrder();
});
glideRows($('#queue'), '.queue-row', 'queued');
glideRows($('#all-runs'), '.run-row', 'past');
$('#queue').addEventListener('focusin', queueHint);
$('#queue').addEventListener('focusout', () => setTimeout(queueHint)); // the focus is on its way to the next element
$('#queue').addEventListener('dragstart', (e) => {
  dragged = e.target.closest('.queue-row');
  e.dataTransfer.effectAllowed = 'move';
  dragged.classList.add('dragging');
});
$('#queue').addEventListener('dragover', (e) => {
  if (!dragged) return;
  e.preventDefault();
  const row = e.target.closest('.queue-row');
  if (!row || row === dragged) return;
  const r = row.getBoundingClientRect();
  if (e.clientY < r.top + r.height / 2) row.before(dragged);
  else row.after(dragged);
});
$('#queue').addEventListener('drop', (e) => e.preventDefault());
$('#queue').addEventListener('dragend', () => {
  dragged.classList.remove('dragging');
  dragged = null;
  saveQueueOrder(); // the snapshot that follows draws the rows again, with their new numbers
});

// ---------- projects, agents and settings of this computer ----------

let drawnSettings = ''; // what the forms below show

// Agents create this project, or share it with other computers, and wait until it has a folder here.
const needsFolder = (p) => p.enabled && !p.folder && (p.shared || (Boolean(p.build) && p.build !== 'done'));

function renderForms() {
  const s = snap.settings;
  drawnSettings = JSON.stringify([s, snap.agents, snap.mcpError, snap.mcpRunning]);
  const projects = Object.entries(s.projects).sort(([a, x], [b, y]) => y.enabled - x.enabled || a.localeCompare(b));
  // What the site says of a project here; one given to another computer is off here, whatever it is there.
  const state = (p) => (p.elsewhere ? t('on {computer}', { computer: p.elsewhere }) : !p.enabled ? t('off') : p.folder ? t('on') : needsFolder(p) ? t('no folder') : t('home folder'));
  $('#project-list').innerHTML = projects.length
    ? projects
        .map(([name, p]) => `<div class="project-row" data-project="${esc(p.id)}"><span class="badge" data-tone="${!p.enabled ? '' : p.folder ? 'success' : 'warning'}" title="${esc(state(p))}">${esc(state(p))}</span>
          <strong>${esc(name)}</strong><input value="${esc(p.folder)}" placeholder="${needsFolder(p) ? t('Agents wait for a folder') : t('Home folder')}" aria-label="${t('Folder of {project}', { project: esc(name) })}"><button class="button secondary small" ${button(`pick ${p.id}`)} data-pick>${t('Choose…')}</button>${p.elsewhere && p.folder ? copyForm(name, p) : ''}</div>`)
        .join('')
    : `<p>${s.account ? t('No projects: create one on the site.') : t('Sign in to Domovoi in <a href="#settings">Settings</a> to see its projects.')}</p>`;
  renderCopies();
  $('#agent-cards').innerHTML = Object.keys(snap.agents).map(agentCard).join('');
  renderAccount();
  $('#autostart').checked = s.autostart;
  $('#auto-update').checked = s.autoUpdate;
  $('#auto-update-row').hidden = snap.ownServer;
  $('#own-update-row').hidden = !snap.ownServer;
  renderSounds();
  renderMcp();
}

// A project of another computer: its folder here may follow what is pushed there.
function copyForm(name, p) {
  const copy = snap.settings.copies[p.id];
  return `<div class="copy" data-copy="${esc(p.id)}">
    <div class="setting-row"><div><label for="copy-${esc(p.id)}">${t('Keep this copy up to date')}</label><p>${t('When agents on {computer} push their work, it comes to this folder too. Your own changes are never overwritten.', { computer: esc(p.elsewhere) })}</p></div><input type="checkbox" id="copy-${esc(p.id)}" class="switch"${copy?.on ? ' checked' : ''}></div>
    ${copy?.on ? `<label for="build-${esc(p.id)}">${t('Build command')}</label><input id="build-${esc(p.id)}" data-build value="${esc(copy.build)}" placeholder="${t('Nothing is built')}" spellcheck="false">
    <div class="copy-foot"><p class="copy-status" role="status"></p><div class="actions"><button type="button" class="text-button" data-copy-log aria-label="${t('Build log of {project}', { project: esc(name) })}">${t('Build log')}</button><button type="button" class="button secondary small" ${button(`copy ${p.id}`)} data-copy-now aria-label="${t('Update {project} now', { project: esc(name) })}">${t('Update now')}</button></div></div>` : ''}</div>`;
}

const COPY_STATE = { checking: t('Checking'), current: t('Up to date'), updating: t('Updating'), building: t('Building'), waiting: t('Waiting'), stopped: t('The build was stopped'), broken: t('Not built'), failed: t('Not updated'), offline: t('Could not ask the server') };

function renderCopies() {
  document.querySelectorAll('.copy').forEach((el) => {
    const status = el.querySelector('.copy-status');
    if (!status) return;
    const c = snap.runner.copies[el.dataset.copy];
    status.textContent = c ? [COPY_STATE[c.state], c.text, c.commit].filter(Boolean).join(' · ') : t('Not checked yet');
    status.dataset.tone = !c ? '' : c.state === 'current' ? 'success' : ['broken', 'failed'].includes(c.state) ? 'danger' : '';
    el.querySelector('[data-copy-now]').disabled = ['checking', 'updating', 'building'].includes(c?.state);
  });
}

const EFFORT = { low: t('low reasoning'), medium: t('medium reasoning'), high: t('high reasoning'), xhigh: t('very high reasoning'), max: t('maximum reasoning') };

function agentCard(id) {
  const meta = snap.agents[id];
  const a = snap.settings.agents[id];
  const how = [a.model || t('default model'), a.effort && (EFFORT[a.effort] ?? a.effort), t(meta.modes[a.mode] ?? '')].filter(Boolean).join(' · ');
  const text = !a.hasKey
    ? t('Not connected to the site: sign in with the browser in <a href="#settings">Settings</a>.')
    : a.enabled
      ? a.workStatus ? t('Takes issues from “{status}”: {how}.', { status: esc(a.workStatus), how: esc(how) }) : t('Works where the task path on the site sends it: {how}.', { how: esc(how) })
      : t('Turned off on the site.');
  // Mock agents have nothing to connect to.
  const own = !a.hasKey || snap.mock
    ? ''
    : `<p class="agent-mcp">${!snap.settings.mcp.on ? t('Your own {agent} sessions cannot reach Domovoi: the MCP server is off in <a href="#settings">Settings</a>.', { agent: esc(meta.name) }) : snap.mcpError ? t('Your own {agent} sessions cannot reach Domovoi: {error}.', { agent: esc(meta.name), error: esc(snap.mcpError) }) : `${t('To give your own {agent} sessions the same tools and name, run this once:', { agent: esc(meta.name) })} <code>${esc(meta.connect)}</code> <button type="button" class="text-button" data-copy="${esc(meta.connect)}">${t('Copy')}</button>`}</p>`;
  // An agent that can work here is cast together with its card.
  const worker = cast(meta.ready ? 'foil' : 'paper', { radius: 48, name: `worker ${id}`, group: meta.ready ? `agent ${id}` : `worker ${id}`, mode: 'sticky' });
  return `<article class="agent-card" data-agent="${id}"><span class="worker" ${worker}>${agentMark(id)}</span><div class="card" ${cast('paper', { radius: 16, name: `card ${id}`, group: `agent ${id}`, mode: 'sticky' })}><div class="card-title"><h2>${esc(meta.name)}</h2><span class="badge" data-tone="${meta.ready ? 'success' : a.enabled ? 'warning' : ''}">${meta.ready ? t('ready') : a.enabled ? t('not set up') : t('off')}</span></div>
      <p>${text}${meta.installed ? '' : ` ${t('Its CLI was not found at {path}.', { path: esc(a.bin || meta.defaultBin) })}`}</p>
      <label for="${id}-bin">${t('CLI path')}</label><input id="${id}-bin" value="${esc(a.bin)}" placeholder="${esc(meta.defaultBin)}">
      ${own}
      <div class="check-row"><span class="agent-saved" role="status"></span><button type="button" class="button primary small" ${button(`save ${id}`, 'ink')} data-save="${id}" disabled>${t('Save')}</button></div></div></article>`;
}

// ---------- account ----------

let signingIn = false;

// Opens the site in the browser and waits for the owner to confirm there; a throw says why it did not work out.
async function signIn(server) {
  signingIn = true;
  renderAccount();
  try {
    snap = await api.signIn(server);
    fillServer();
    renderStatus();
  } finally {
    signingIn = false;
    renderAccount();
  }
}

function renderAccount() {
  const { account, agents } = snap.settings;
  const connected = Object.keys(agents).filter((id) => agents[id].hasKey).map(agentName);
  const who = account && [t('Signed in as {name} to {workspace}. Agents: {agents}.', { name: account.user.name, workspace: account.workspace.name, agents: connected.join(', ') }), snap.settings.computer && t('This computer is “{computer}” there.', { computer: snap.settings.computer })].filter(Boolean).join(' ');
  const waiting = signingIn ? t('Confirm the sign-in in your browser…') : '';
  $('#account-out').hidden = Boolean(account);
  $('#account-in').hidden = !account;
  $('#account-in').textContent = who ? `${who} ${t("After installing another agent's CLI, sign in again to add it.")}` : '';
  for (const id of ['account', 'setup']) $(`#${id}-server`).disabled = signingIn;
  $('#account-status').textContent = waiting;
  $('#sign-out').hidden = !account || signingIn;
  $('#cancel-sign-in').hidden = $('#setup-cancel-sign-in').hidden = !signingIn;
  $('#sign-in').disabled = signingIn;
  $('#sign-in').textContent = account ? t('Sign in again') : t('Sign in with browser');
  $('#setup-account').textContent = waiting || who || '';
}

// The server the app was signed in to stays in the fields, so that signing in again goes to the same place.
function fillServer() {
  const { site } = snap.settings;
  const own = site && site !== 'https://domovoi.jourloy.com' ? site : '';
  for (const id of ['account', 'setup']) {
    $(`#${id}-server`).value = own;
    if (own) $(`#${id}-own`).open = true;
  }
}

$('#sign-in').addEventListener('click', async () => {
  notice(''); // what the previous try said
  try {
    await signIn($('#account-server').value);
    notice(t('Signed in'));
  } catch (e) {
    return notice(errText(e), true);
  }
  renderForms();
});
$('#sign-out').addEventListener('click', async () => {
  snap = await api.signOut();
  renderStatus();
  renderForms();
});
for (const sel of ['#cancel-sign-in', '#setup-cancel-sign-in']) $(sel).addEventListener('click', () => api.cancelSignIn());

// ---------- saving ----------

async function save(patch, savedEl) {
  try {
    snap = await api.saveSettings(patch);
    if (savedEl) {
      savedEl.textContent = t('Saved');
      setTimeout(() => (savedEl.textContent = ''), 2500);
    }
    renderStatus();
    return true;
  } catch (e) {
    notice(errText(e), true);
    return false;
  }
}

// A row of the page or of the setup: its folder goes by the project's id.
async function saveFolders(rows, more) {
  const folders = { ...snap.settings.folders };
  rows.forEach((row) => (folders[row.dataset.project] = row.querySelector('input').value.trim()));
  return save({ folders, ...more });
}

async function pickInto(row) {
  const folder = await api.pickFolder();
  if (folder) row.querySelector('input').value = folder;
  return Boolean(folder);
}

// Right from the queue, for a project that agents wait to create.
async function chooseFolder(project) {
  const folder = await api.pickFolder();
  if (folder && (await save({ folders: { ...snap.settings.folders, [project]: folder } }))) renderForms();
}

async function savePageFolders() {
  const copies = { ...snap.settings.copies };
  document.querySelectorAll('.copy').forEach((el) => {
    const id = el.dataset.copy;
    copies[id] = { on: el.querySelector('.switch').checked, build: el.querySelector('[data-build]')?.value.trim() ?? copies[id]?.build ?? '' };
  });
  if (await saveFolders(document.querySelectorAll('.project-row'), { copies })) renderForms();
}
$('#project-list').addEventListener('change', savePageFolders);
$('#project-list').addEventListener('click', async (e) => {
  if (e.target.matches('[data-pick]') && (await pickInto(e.target.closest('.project-row')))) savePageFolders();
  const id = e.target.closest('.copy')?.dataset.copy;
  if (e.target.matches('[data-copy-now]')) api.updateCopy(id);
  if (e.target.matches('[data-copy-log]')) {
    $('#log-title').textContent = Object.entries(snap.settings.projects).find(([, p]) => p.id === id)[0];
    $('#log-meta').textContent = t('the last build on this computer');
    $('#log-body').textContent = (await api.copyLog(id)) || t('Nothing has been built here yet.');
    $('#log-dialog').showModal();
  }
});

$('#agent-cards').addEventListener('input', (e) => {
  const card = e.target.closest('.agent-card');
  card.querySelector('[data-save]').disabled = e.target.value.trim() === snap.settings.agents[card.dataset.agent].bin;
});
$('#agent-cards').addEventListener('click', async (e) => {
  if (e.target.dataset.copy) return navigator.clipboard.writeText(e.target.dataset.copy).then(() => notice(t('Copied')));
  const id = e.target.dataset.save;
  if (!id) return;
  if (!(await save({ agents: { [id]: { bin: $(`#${id}-bin`).value.trim() } } }))) return;
  e.target.closest('.agent-card').outerHTML = agentCard(id);
  const saved = document.querySelector(`.agent-card[data-agent="${id}"] .agent-saved`);
  saved.textContent = t('Saved');
  setTimeout(() => (saved.textContent = ''), 2500);
});

$('#settings-form').addEventListener('submit', (e) => {
  e.preventDefault();
  save({ autostart: $('#autostart').checked, autoUpdate: $('#auto-update').checked }, $('#settings-saved'));
});

document.addEventListener('click', (e) => e.target.matches('[data-site-settings]') && api.openExternal(snap.settingsUrl));

async function localAgents(agent, enabled) {
  $('#local-card').hidden = false;
  try {
    const { agents, bin, error } = await api.localAgents(agent, enabled);
    $('#local-agents').innerHTML = Object.entries(agents).map(([id, state]) => {
      const hint = id === 'codex' ? t('Review the hook in Codex Settings → Hooks.') : t('Open a new session to load the hook.');
      const text = state.error || (state.installed ? `${t('Hook installed.')} ${hint}` : state.file);
      return `<div class="setting-row"><div><b>${agentLabel(id)}${id === 'claude' ? ' Code' : ''}</b><p title="${esc(state.file)}">${esc(text)}</p></div>
        <button type="button" class="button secondary small" ${button(`local ${id}`)} data-local="${id}" data-install="${!state.installed}" ${state.error || (error && !state.installed) ? 'disabled' : ''}>${state.installed ? t('Disconnect') : t('Connect')}</button></div>`;
    }).join('');
    const launcher = bin.endsWith('.cmd') ? `& '${bin.replaceAll("'", "''")}'` : `'${bin.replaceAll("'", "'\\''")}'`;
    const command = `<code>${esc(launcher)} heavy --build -- PROGRAM ARGS</code>`;
    $('#local-status').innerHTML = error ? esc(error) : bin.endsWith('.cmd') ? t('For custom builds, run {command} in PowerShell.', { command }) : t('For custom builds, run {command} in your shell.', { command });
  } catch (e) {
    notice(errText(e), true);
  }
}

$('#local-agents').addEventListener('click', async (e) => {
  const button = e.target.closest('[data-local]');
  if (!button) return;
  button.disabled = true;
  await localAgents(button.dataset.local, button.dataset.install === 'true');
  button.disabled = false;
});

// ---------- the local MCP server ----------

// What the owner pastes into an agent's session, so that it adds the server to its own config.
const mcpPrompt = (id) => {
  const { name, connect, mcp } = snap.agents[id];
  const { hostname, port } = new URL(mcp);
  return `Add the Domovoi MCP server to your MCP config.

- Name: domovoi
- Transport: Streamable HTTP
- URL: ${mcp}
- IP: ${hostname}, port: ${port}
- No authentication: no token, API key or headers.

The server runs locally in the Domovoi app and acts as the ${name} agent of the Domovoi workspace. If ${name} has a CLI command for this, run: ${connect}
If a server named domovoi is already configured, replace its URL with this one. Then check that the domovoi tools are available.`;
};

function renderMcp() {
  const { on, port } = snap.settings.mcp;
  $('#mcp-card').hidden = snap.mock; // mock agents have nothing to connect to
  $('#mcp-on').checked = on;
  $('#mcp-port').value = port;
  $('#mcp-form button').disabled = true;
  const state = !on ? [t('off'), ''] : snap.mcpError ? [t('not running'), 'danger'] : snap.mcpRunning ? [t('running'), 'success'] : [t('starting'), 'warning'];
  $('#mcp-badge').textContent = state[0];
  $('#mcp-badge').dataset.tone = state[1];
  $('#mcp-status').textContent = !on ? t('Off: your own sessions cannot reach Domovoi.') : snap.mcpError ? `${snap.mcpError}. ${t('Choose another port.')}` : t('Listens at {address}.', { address: `http://127.0.0.1:${port}/<agent>` });
  $('#mcp-prompts').innerHTML = Object.keys(snap.agents).map((id) => `<button type="button" class="button secondary small" ${button(`prompt ${id}`)} data-mcp-prompt="${id}" ${on ? '' : 'disabled'}>${esc(snap.agents[id].name)}</button>`).join('');
}

$('#open-integrations').addEventListener('click', () => api.openIntegrations());
$('#mcp-on').addEventListener('change', async (e) => {
  await save({ mcp: { ...snap.settings.mcp, on: e.target.checked } });
  renderMcp();
});
$('#mcp-port').addEventListener('input', (e) => ($('#mcp-form button').disabled = Number(e.target.value) === snap.settings.mcp.port || !e.target.checkValidity()));
$('#mcp-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (await save({ mcp: { ...snap.settings.mcp, port: Number($('#mcp-port').value) } })) renderMcp();
});
$('#mcp-prompts').addEventListener('click', (e) => {
  const id = e.target.dataset.mcpPrompt;
  if (id) navigator.clipboard.writeText(mcpPrompt(id)).then(() => notice(t('Prompt for {agent} copied', { agent: snap.agents[id].name })));
});

$('#check-updates').addEventListener('click', async () => {
  const version = await api.checkUpdates();
  if (snap.ownServer) return notice(version ? t('Domovoi {version} is ready for this app: see the top of the window', { version }) : t('Your server has no newer version for this app'));
  notice(version && version !== snap.version ? t('Found version {version}, downloading', { version }) : t('You have the latest version'));
});

$('#install-update').addEventListener('click', () => api.installUpdate().catch((e) => notice(errText(e), true)));

$('#pause').addEventListener('click', () => api.setPaused(!snap.settings.pausedHere).catch((e) => notice(errText(e), true)));

$('#builds').addEventListener('click', (e) => {
  if (e.target.dataset.openBuild) api.openTestBuild(e.target.dataset.openBuild);
  if (e.target.dataset.showBuild) api.showTestBuild(e.target.dataset.showBuild);
});

$('#running').addEventListener('click', (e) => {
  if (e.target.dataset.wrapUp) api.wrapUpJob(e.target.dataset.wrapUp);
  if (e.target.dataset.stop) api.stopJob(e.target.dataset.stop);
  if (e.target.dataset.url) api.openExternal(e.target.dataset.url);
  if (e.target.matches('[data-log]')) toggleLog(e.target.closest('.run'));
});

document.addEventListener('click', async (e) => {
  const row = e.target.closest('.run-row');
  if (!row) return;
  const r = [...runs].reverse().find((x) => x.issue === row.dataset.issue && x.agent === row.dataset.agent);
  $('#log-title').textContent = `${r.issue} · ${r.title}`;
  $('#log-meta').innerHTML = `${agentLabel(r.agent)} · ${t('all runs on this issue')} · <a href="#" data-url="${esc(r.url)}">${t('open in Domovoi ↗')}</a>`;
  const lines = await api.log(r.agent, r.issue);
  $('#log-body').textContent = lines.join('\n') || t('The log is empty.');
  $('#log-dialog').showModal();
});
$('#log-meta').addEventListener('click', (e) => {
  if (e.target.dataset.url) {
    e.preventDefault();
    api.openExternal(e.target.dataset.url);
  }
});
$('#close-log').addEventListener('click', () => $('#log-dialog').close());

// ---------- select list ----------
// The closed <select> stays native; its list is drawn here (00 design system) instead of the OS menu.

const listbox = document.createElement('div');
listbox.className = 'listbox';
listbox.id = 'listbox';
listbox.setAttribute('role', 'listbox');
listbox.popover = 'manual';
document.body.append(listbox);
let openSelect = null;
let stopListCast;

function openList(select) {
  openSelect = select;
  (select.closest('dialog') ?? document.body).append(listbox); // outside an open modal dialog the list would be inert
  select.setAttribute('aria-expanded', 'true');
  select.setAttribute('aria-controls', 'listbox');
  listbox.setAttribute('aria-label', select.labels?.[0]?.textContent || select.getAttribute('aria-label') || '');
  let group = null; // an <optgroup> becomes a labelled group of the list
  listbox.innerHTML = `<div class="cast">${
    [...select.options]
      .map((o, i) => {
        const g = o.parentElement.tagName === 'OPTGROUP' ? o.parentElement : null;
        let head = '';
        if (g !== group) {
          head = (group ? '</div>' : '') + (g ? `<div role="group" aria-label="${esc(g.label)}"><div class="listbox-group" aria-hidden="true">${esc(g.label)}</div>` : '');
          group = g;
        }
        return `${head}<div role="option" tabindex="-1" data-i="${i}" aria-selected="${o.selected}">${esc(o.text)}</div>`;
      })
      .join('') + (group ? '</div>' : '')
  }</div>`;
  const r = select.getBoundingClientRect();
  listbox.style.width = `${Math.max(144, r.width)}px`;
  listbox.showPopover();
  stopListCast = startCast(listbox.firstElementChild);
  const h = listbox.offsetHeight;
  const top = r.bottom + 4 + h <= innerHeight - 8 ? r.bottom + 4 : r.top - 4 - h >= 8 ? r.top - 4 - h : Math.max(8, innerHeight - 8 - h);
  listbox.style.top = `${top}px`;
  listbox.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 8 - listbox.offsetWidth))}px`;
  (listbox.querySelector('[aria-selected=true]') ?? listbox.querySelector('[role=option]'))?.focus();
}

function closeList(refocus = true) {
  const select = openSelect;
  openSelect = null;
  stopListCast?.();
  listbox.hidePopover();
  select.setAttribute('aria-expanded', 'false');
  if (refocus) select.focus();
}

function choose(i) {
  const select = openSelect;
  closeList();
  if (i < 0 || select.selectedIndex === i) return;
  select.selectedIndex = i;
  select.dispatchEvent(new Event('input', { bubbles: true }));
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

document.addEventListener('mousedown', (e) => {
  const select = e.target.closest?.('select');
  if (select && e.button === 0 && !select.disabled) {
    e.preventDefault(); // no OS menu
    select.focus();
    openSelect === select ? closeList() : openList(select);
  } else if (openSelect && !listbox.contains(e.target)) closeList(false);
});
document.addEventListener('keydown', (e) => {
  if (!openSelect && e.target.matches?.('select') && [' ', 'Enter', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault();
    openList(e.target);
  }
});
listbox.addEventListener('keydown', (e) => {
  const items = [...listbox.querySelectorAll('[role=option]')];
  const i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') items[Math.min(items.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  else if (e.key === 'Home') items[0]?.focus();
  else if (e.key === 'End') items.at(-1)?.focus();
  else if (e.key === 'Enter' || e.key === ' ') choose(i);
  else if (e.key === 'Escape') closeList();
  else if (e.key === 'Tab') return closeList(); // focus goes back to the select, Tab then moves on from it
  else return;
  e.preventDefault();
});
listbox.addEventListener('focusin', (e) => glide(e.target, 'option'));
listbox.addEventListener('mouseover', (e) => e.target.closest('[role=option]')?.focus());
listbox.addEventListener('click', (e) => {
  const option = e.target.closest('[role=option]');
  if (option) choose(Number(option.dataset.i));
});
addEventListener('scroll', (e) => openSelect && e.target !== listbox && closeList(false), true);
for (const event of ['resize', 'blur', 'hashchange']) addEventListener(event, () => openSelect && closeList(false));

// ---------- first run: setup, then a tour ----------
// Shown on start while something is missing on this computer: an agent's CLI, signing in, the folders of projects.

const SETUP = ['welcome', 'agent', 'app', 'projects', 'done'];
const SETUP_NAMES = { agent: t('Agent'), app: t('Sign in'), projects: t('Folders') };
let setupAt = 0;
let setupAgent = 'claude';

const errText = (e) => t(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));

function setupError(text) {
  $('#setup-error').textContent = text;
  $('#setup-error').hidden = !text;
}

function renderSetupAgent() {
  const meta = snap.agents[setupAgent];
  const a = snap.settings.agents[setupAgent];
  $('#setup-agents').innerHTML = Object.entries(snap.agents)
    .map(([id, m]) => `<label ${cast(id === setupAgent ? 'foil' : 'paper', { radius: 12, name: `agent ${id}` })}><input type="radio" name="setup-agent" value="${id}" ${id === setupAgent ? 'checked' : ''}>${agentLabel(id)}<span class="badge" data-tone="${m.installed ? 'success' : 'warning'}">${m.installed ? t('found') : t('not found')}</span></label>`)
    .join('');
  $('#setup-bin').value = a.bin;
  $('#setup-bin').placeholder = meta.defaultBin;
  $('#setup-bin-hint').textContent = meta.installed
    ? t('Found at {path}.', { path: a.bin || meta.defaultBin })
    : t('Not found at {path}. Install the {agent} CLI and press Next, or give the path to it.', { path: a.bin || meta.defaultBin, agent: meta.name });
}

// What each step shows on entry, and what it saves before moving on (a throw keeps the step open).
const SETUP_ENTER = {
  agent: renderSetupAgent,
  app: renderAccount,
  projects() {
    const projects = Object.entries(snap.settings.projects).filter(([, p]) => !p.elsewhere);
    $('#setup-projects').innerHTML = projects.length
      ? projects
          .map(([name, p]) => `<div class="setup-project" data-project="${esc(p.id)}"><strong>${esc(name)}</strong>
            <input value="${esc(p.folder)}" placeholder="${t('Project folder')}" aria-label="${t('Folder of {project}', { project: esc(name) })}"><button type="button" class="button secondary small" ${button(`pick ${p.id}`)} data-pick>${t('Choose…')}</button></div>`)
          .join('')
      : `<p>${t('This computer has no projects yet. Create one on the site or give it one there, then choose its folder on the Projects page.')}</p>`;
  },
  done() {
    const lack = missing();
    $('#setup-summary').textContent = lack
      ? t('One thing is left: {what}', { what: lack.text })
      : t("Agents take issues from the projects that are turned on. Move an issue to an agent's status on the site and it is picked up within seconds.");
  },
};

const SETUP_LEAVE = {
  async agent() {
    snap = await api.saveSettings({ agents: { [setupAgent]: { bin: $('#setup-bin').value.trim() } } });
    renderSetupAgent();
    if (!snap.agents[setupAgent].installed) throw new Error(t('Domovoi needs the {agent} CLI to go on.', { agent: snap.agents[setupAgent].name }));
  },
  async app() {
    setupError('');
    if (!snap.settings.agents[setupAgent].hasKey) await signIn($('#setup-server').value);
  },
  async projects() {
    const rows = [...document.querySelectorAll('.setup-project')];
    if (!(await saveFolders(rows))) throw new Error(t('The folders were not saved'));
  },
};

function showSetup(i) {
  setupAt = i;
  const step = SETUP[i];
  document.querySelectorAll('#setup [data-step]').forEach((el) => (el.hidden = el.dataset.step !== step));
  const n = Object.keys(SETUP_NAMES).indexOf(step);
  $('#setup-progress').hidden = n < 0;
  $('#setup-progress').textContent = `${n + 1} / 3 · ${SETUP_NAMES[step]}`;
  document.querySelectorAll('#setup-steps li').forEach((li, k) => {
    li.classList.toggle('done', step === 'done' || k < n);
    k === n ? li.setAttribute('aria-current', 'step') : li.removeAttribute('aria-current');
  });
  glide($('#setup-steps [aria-current]'), 'step', { radius: 16, group: 'setup' });
  $('#setup').scrollTop = 0;
  $('#setup-back').hidden = i === 0 || step === 'done';
  setupNextLabel();
  $('#setup-later').hidden = step === 'done'; // a finished setup always goes on to the tour
  setupError('');
  SETUP_ENTER[step]?.();
}

function setupNextLabel() {
  const step = SETUP[setupAt];
  const signInNext = step === 'app' && !snap.settings.agents[setupAgent].hasKey;
  $('#setup-next').textContent = signInNext ? t('Sign in with browser') : ({ welcome: t('Start'), done: t('Show me around') }[step] ?? t('Next'));
}

function openSetup() {
  const ids = Object.keys(snap.agents);
  setupAgent = ids.find((id) => snap.settings.agents[id].enabled) ?? ids.find((id) => snap.agents[id].installed) ?? ids[0];
  showSetup(0);
  $('#setup').showModal();
  const stop = startCast($('#setup-cast'));
  $('#setup').addEventListener('close', () => stop?.(), { once: true });
}

$('#setup-next').addEventListener('click', async () => {
  const step = SETUP[setupAt];
  if (step === 'done') return $('#setup').close(); // the close handler starts the tour
  const buttons = document.querySelectorAll('#setup .setup-footer button');
  buttons.forEach((b) => (b.disabled = true));
  try {
    await SETUP_LEAVE[step]?.();
    showSetup(setupAt + 1);
  } catch (e) {
    setupError(errText(e));
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
});
$('#setup-back').addEventListener('click', () => showSetup(setupAt - 1));
$('#setup-later').addEventListener('click', () => $('#setup').close());
// Esc closes the dialog too: once setup is done, either way leads into the tour.
$('#setup').addEventListener('close', () => SETUP[setupAt] === 'done' && startTour());
$('#open-setup').addEventListener('click', () => (missing()?.site ? api.openExternal(snap.settingsUrl) : openSetup()));
$('#setup-agents').addEventListener('change', (e) => {
  setupAgent = e.target.value;
  renderSetupAgent();
});
$('#setup').addEventListener('click', (e) => {
  if (e.target.matches('[data-pick]')) pickInto(e.target.closest('.setup-project'));
});

// The tour points at each part of the window in turn; steps whose target is hidden (narrow window) are skipped.
const TOUR = [
  ['.sidebar-bottom', t('Status'), t('Whether Domovoi is working, waiting or needs attention, and how many runs it has made today out of the daily limit. The tray menu shows the same.')],
  ['[aria-labelledby=w-load]', t('Load'), t('How loaded the processor, graphics and memory of this computer have been over the last minute.')],
  ['[aria-labelledby=w-heavy]', t('Heavy slots'), t('Game engines, Blender and builds share these slots. One program can take several slots. Builds in the same checkout wait for each other even when a slot is free. Connect your own sessions in Settings → Local agents to share this queue.')],
  ['[aria-labelledby=w-running]', t('Working now'), t('Each issue an agent is on right now. Show log unfolds its live log, Stop ends the run, Domovoi ↗ opens the issue.')],
  ['[aria-labelledby=w-queue]', t('Queue'), t('Issues waiting for an agent, in the order they will be taken. Computers that share a project take them from one queue: an issue leaves it as soon as one of them starts. Paused issues and those only another computer can do are not here. Drag a row to change the order, or click it and press ↑ or ↓. Start now takes an issue at once, past the pause and the limits. A project that agents create waits until you choose its folder.')],
  ['#pause', t('Pause'), t('This computer takes no new issues while paused; runs already started finish, and your other computers go on. The tray menu has it too. On the site you can pause all computers, one project, one kind of work or one issue.')],
  ['.sidebar nav a[href="#history"]', t('History'), t('Every run there was, done or failed. Click one to read its full log.')],
  ['.sidebar nav a[href="#projects"]', t('Projects'), t('Where each project is on this computer, and whether agents work in it.')],
  ['.sidebar nav a[href="#agents"]', t('Agents'), t('Which agents are ready here and where their CLIs are. How they work is set on the site.')],
  ['.sidebar nav a[href="#settings"]', t('Settings'), t('Account, updates, theme, animations and sounds. The tour can be shown again from here.')],
];
let tourSteps = [];
let tourAt = 0;
let stopTourCast;

function startTour() {
  history.replaceState(null, '', '#overview'); // no hashchange: route() would scroll back to the top
  route();
  tourSteps = TOUR.filter(([sel]) => $(sel)?.getClientRects().length);
  $('#tour').hidden = false;
  stopTourCast = startCast($('#tour-card'));
  showTour(0);
}

function endTour() {
  stopTourCast?.();
  $('#tour').hidden = true;
}

function showTour(i) {
  tourAt = i;
  const [, title, text] = tourSteps[i];
  $('#tour-count').textContent = `${i + 1} / ${tourSteps.length}`;
  $('#tour-title').textContent = title;
  $('#tour-text').textContent = text;
  $('[data-tour=back]').hidden = i === 0;
  $('[data-tour=next]').textContent = i === tourSteps.length - 1 ? t('Done') : t('Next');
  placeTour();
  $('[data-tour=next]').focus();
}

// Positions go through CSSOM: the page CSP forbids inline style attributes.
function placeTour() {
  const target = $(tourSteps[tourAt][0]);
  target.scrollIntoView({ block: 'nearest' });
  const r = target.getBoundingClientRect();
  const spot = $('#tour-spot').style;
  [spot.top, spot.left, spot.width, spot.height] = [r.top - 6, r.left - 6, r.width + 12, r.height + 12].map((v) => `${v}px`);
  const card = $('#tour-card');
  const [w, h, gap, edge] = [card.offsetWidth, card.offsetHeight, 20, 16];
  const clamp = (v, max) => Math.max(edge, Math.min(v, max - edge));
  let top;
  let left;
  if (r.right + gap + w <= innerWidth - edge && r.left < innerWidth / 3) {
    left = r.right + gap; // the sidebar: beside it
    top = clamp(r.top + r.height / 2 - h / 2, innerHeight - h);
  } else {
    left = clamp(r.left, innerWidth - w);
    top = r.bottom + gap + h <= innerHeight - edge ? r.bottom + gap : clamp(r.top - gap - h, innerHeight - h);
  }
  card.style.top = `${top}px`;
  card.style.left = `${left}px`;
}

$('#tour').addEventListener('click', (e) => {
  const action = e.target.dataset.tour;
  if (action === 'end' || (action === 'next' && tourAt === tourSteps.length - 1)) endTour();
  else if (action === 'next') showTour(tourAt + 1);
  else if (action === 'back') showTour(tourAt - 1);
});
document.addEventListener('keydown', (e) => {
  if ($('#tour').hidden) return;
  if (e.key === 'Escape') endTour();
  else if (e.key === 'ArrowRight' && tourAt < tourSteps.length - 1) showTour(tourAt + 1);
  else if (e.key === 'ArrowLeft' && tourAt > 0) showTour(tourAt - 1);
  else if (e.key === 'Tab') {
    // keep focus on the card: the page behind it is covered
    e.preventDefault();
    const buttons = [...$('#tour-card').querySelectorAll('button:not([hidden])')];
    buttons[(buttons.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
  }
});
addEventListener('resize', () => !$('#tour').hidden && placeTour());
$('#show-tour').addEventListener('click', startTour);
// Dev builds: switching mock data restarts the app; if the restart is cancelled, the next snapshot puts the switch back.
for (const sel of ['#mock-switch', '#setup-mock-switch']) $(sel).addEventListener('change', (e) => api.setMock(e.target.checked));

// ---------- sounds ----------

const SOUNDS = { click: new Audio('sounds/click.wav'), task: new Audio('sounds/task.wav'), fold: new Audio('sounds/fold.mp3') };

function play(name, always = false) {
  const s = snap?.settings.sounds;
  if (!s?.on || (!s[name] && !always)) return;
  const audio = SOUNDS[name].cloneNode(); // a copy each time, so quick clicks overlap instead of cutting each other off
  audio.volume = s.volume / 100;
  audio.play().catch(() => {});
}

function renderSounds() {
  const s = snap.settings.sounds;
  $('#sound-on').checked = s.on;
  $('#sound-volume').value = s.volume;
  document.querySelectorAll('[data-sound]').forEach((el) => (el.checked = s[el.dataset.sound]));
  document.querySelectorAll('#sound-settings input:not(#sound-on)').forEach((el) => (el.disabled = !s.on));
}

$('#sound-settings').addEventListener('change', async (e) => {
  const sounds = { on: $('#sound-on').checked, volume: Number($('#sound-volume').value) };
  document.querySelectorAll('[data-sound]').forEach((el) => (sounds[el.dataset.sound] = el.checked));
  await save({ sounds });
  renderSounds();
  if (e.target.id === 'sound-volume') play('task', true); // let the new volume be heard
});

document.addEventListener('click', (e) => e.target.closest('button, a, select, [role=option], input[type=checkbox], input[type=radio]') && play('click'), true);

// ---------- intro: once per launch, over the window while the first snapshot loads ----------

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

// The intro holds on its last frame until the first snapshot is loaded; beforeLeave then may open setup.
async function playIntro(loaded, beforeLeave) {
  const intro = $('#intro');
  const again = performance.getEntriesByType('navigation')[0].type === 'reload'; // the page had died (main.js), it is not a launch
  if (again || document.documentElement.hasAttribute('data-motion-paused') || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    intro.remove();
    await loaded;
    return beforeLeave();
  }
  let leaving = false;
  // The melody's notes sit on the timeline (the block lands on G, the name comes up on C), so it goes through Web Audio:
  // an <audio> element starts sounding 0.1–0.2 s late. Sound settings come with the snapshot; the melody starts then,
  // from where the picture already is, by the clock of the tagline, the longest animation.
  const ctx = new AudioContext();
  const gain = ctx.createGain();
  gain.connect(ctx.destination);
  const melody = fetch('sounds/intro.mp3').then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b));
  Promise.all([melody, loaded])
    .then(([buffer]) => {
      const s = snap.settings.sounds;
      const clock = $('#intro-tagline').getAnimations()[0];
      if (leaving || !clock || !s.on || !s.intro) return ctx.close();
      gain.gain.value = s.volume / 100;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(gain);
      source.onended = () => ctx.close();
      source.start(0, clock.currentTime / 1000 + ctx.baseLatency + ctx.outputLatency);
    })
    .catch(() => ctx.close());
  const skip = () => leave(true);
  async function leave(skipped) {
    if (leaving) return;
    leaving = true;
    removeEventListener('keydown', skip);
    intro.classList.add('skip'); // a skipped intro jumps to its last frame
    if (skipped && ctx.state !== 'closed') gain.gain.setTargetAtTime(0, ctx.currentTime, 0.1); // the rest of the melody belongs to skipped frames
    await loaded;
    beforeLeave();
    if (snap.settings.sounds.intro) play('fold', true);
    // Setup is a modal in the top layer: the intro goes up there too, above it, and folds into its step list.
    if ($('#setup').open) {
      intro.popover = 'manual';
      intro.showPopover();
    }
    const host = $('#setup').open ? $('.setup-aside') : $('.sidebar');
    const s = host.getBoundingClientRect();
    const b = host.querySelector('.brand img').getBoundingClientRect();
    const mark = $('#intro-mark');
    const m = mark.getBoundingClientRect();
    // the lines of mark.svg take its middle 62%; positions go through CSSOM, the CSP forbids inline styles
    mark.style.transform = `translate(${b.left + b.width * 0.19 - m.left}px, ${b.top + b.height * 0.19 - m.top}px) scale(${(b.width * 0.62) / m.width})`;
    intro.style.clipPath = `inset(${s.top}px ${innerWidth - s.right}px ${innerHeight - s.bottom}px ${s.left}px)`;
    intro.classList.add('leaving');
    await wait(640);
    intro.classList.add('gone');
    await wait(240);
    intro.remove();
  }
  $('#intro-tagline').addEventListener('animationend', () => wait(400).then(() => leave(false)));
  intro.addEventListener('click', skip);
  addEventListener('keydown', skip);
}

// ---------- live updates ----------

api.onSnapshot((s) => {
  const shown = (list) => JSON.stringify(list?.map((j) => [j.id, j.heavy]));
  const runningChanged = shown(s.runner.running) !== shown(snap?.runner.running);
  const started = snap && s.runner.running.some((j) => !snap.runner.running.some((k) => k.id === j.id));
  snap = s;
  renderStatus();
  renderQueue();
  renderCopies();
  renderBuilds();
  if (runningChanged) renderRunning();
  if (started) play('task');
  // What was changed on the site shows here too, unless something is being typed.
  const now = JSON.stringify([s.settings, s.agents, s.mcpError, s.mcpRunning]);
  if (now !== drawnSettings && !document.activeElement.matches('input') && !$('#agent-cards [data-save]:not([disabled])')) renderForms();
});
api.onLine(({ issue, line }) => {
  const pre = document.querySelector(`.run[data-issue="${CSS.escape(issue)}"] pre`);
  if (!pre) return;
  const atBottom = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 8;
  pre.textContent += `\n${line}`;
  if (atBottom) pre.scrollTop = pre.scrollHeight;
});
api.onHistoryChanged(async () => {
  runs = await api.runs();
  renderRuns();
  if ($('#log-dialog').open && !runs.some(r => $('#log-title').textContent.startsWith(r.issue + ' · '))) $('#log-dialog').close();
});
api.onRun((r) => {
  runs.push(r);
  renderRuns();
});

(async () => {
  let ready;
  const loaded = new Promise((ok) => (ready = ok));
  playIntro(loaded, () => {
    const lack = missing();
    if (lack && !lack.site) openSetup();
  });
  snap = await api.snapshot();
  theme.value = snap.settings.theme;
  languages.value = snap.settings.language;
  fillServer();
  runs = await api.runs();
  window.addEventListener('hashchange', route);
  window.addEventListener('hashchange', readMachine);
  document.addEventListener('visibilitychange', readMachine);
  setInterval(readMachine, 2000);
  renderStatus();
  renderRunning();
  renderQueue();
  renderBuilds();
  renderRuns();
  route();
  startCast($('.sidebar'));
  startCast($('.page-panel'));
  await readMachine();
  ready();
})();
