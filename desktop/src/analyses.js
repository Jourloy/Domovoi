// Public registry lookups run in the tray, independent of what the language model says.
// RDAP endpoints: https://data.iana.org/rdap/dns.json. .ru uses WHOIS only.

const fs = require('fs');
const path = require('path');

const registries = {
  com: 'https://rdap.verisign.com/com/v1/',
  net: 'https://rdap.verisign.com/net/v1/',
  app: 'https://pubapi.registry.google/rdap/',
  dev: 'https://pubapi.registry.google/rdap/',
  game: 'https://rdap.centralnic.com/game/',
};

async function lookup(domain, url) {
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (domain.endsWith('.ru')) {
    if (!res.ok) return 'unknown';
    const page = await res.text();
    // The official HTTPS service includes the WHOIS record as plain text. Never retain contact data.
    if (page.match(/^domain:\s*(\S+)/im)?.[1].toLowerCase() === domain && /^state:\s*REGISTERED\b/im.test(page)) return 'registered';
    if (page.includes('name="domain" value="' + domain + '"') && page.includes('<b>Ничего не найдено</b>')) return 'missing';
    return 'unknown';
  }
  // Verisign sends the RDAP media type with an empty body for missing .com and .net domains.
  const body = await res.text();
  if (res.status === 404 && !body && res.headers.get('content-type')?.startsWith('application/rdap+json')) return 'missing';
  const data = JSON.parse(body);
  if (res.ok && data.objectClassName === 'domain' && data.ldhName?.toLowerCase() === domain) return 'registered';
  if (res.status === 404 && data.errorCode === 404) return 'missing';
  return 'unknown';
}

async function domains({ domain: label, type }) {
  if (!label) return [];
  if (!/^[a-z0-9-]{1,63}$/.test(label)) throw new Error('Invalid domain label.');
  const zones = ['com', 'ru', 'net', 'app', type === 'game' ? 'game' : 'dev'];
  return Promise.all(zones.map(async (zone) => {
    const domain = label + '.' + zone;
    const url = zone === 'ru' ? 'https://cctld.ru/service/whois/?domain=' + domain : registries[zone] + 'domain/' + domain;
    const status = await lookup(domain, url).catch(() => 'unknown');
    return { domain, status, url, checkedAt: new Date().toISOString() };
  }));
}

const stages = { naming: 'Name check', market: 'Demand and competitors', strategy: 'Findings and options',
  landscape: 'Supply and demand', preferences: 'Reviews and preferences', opportunities: 'Niches to start in',
  context: 'Problem and facts', comparison: 'Comparing the options', conclusion: 'Recommendation and test' };
const profiles = {
  game: 'Game: genre, core loop, mode and player count, target stores, play session and replay value. Look for comparable games on the specified platforms (Steam, itch.io, Roblox, mobile etc.). For each signal use comparable player activity, dated reviews or a release trend. Compare reviews, pricing, release dates and comparable activity, never present sales inferred from reviews as a fact. Test a playable hook.',
  site: 'Website: separate search intent, audience journey and target conversion. Check live results, direct sites, directories, marketplaces and free substitutes. For each signal use a concrete query and result, or an observable conversion step. Compare offers, acquisition channels, trust, onboarding, pricing and friction before conversion. Test a landing page or intent-specific prototype.',
  app: 'Application: identify platform and frequency of use. Check relevant stores, web services and built-in OS or manual substitutes. For each signal use a dated rating, user complaint or repeat usage pattern. Compare workflows, onboarding, reviews, permissions, free tiers, subscriptions, retention and switching costs. Test repeat usage of one core action.',
  other: 'Identify the actual category, buyer, use case and distribution channel first. Select specialized directories, communities and public evidence relevant to this sector. Compare costs, purchase barriers and manual substitutes. Design a low-cost test of actual adoption.',
};

// ours: the site's agent id → this computer's agent, for a report the person gave to one agent.
function jobs(list, site, agents, running, ours = new Map()) {
  return list.flatMap(({ id, stage, attempt, agentId }) => {
    if (running.has(id) || !Object.hasOwn(stages, stage)) return [];
    const agent = agentId ? ours.get(agentId) : agents[(Object.keys(stages).indexOf(stage) + attempt) % agents.length];
    if (!agent) return []; // the chosen agent is off or not on this computer: the report waits for it
    return [{ id, stage, agent, kind: 'analysis', aside: true, title: stages[stage], project: '', url: site.site + '/w/' + site.slug + '/analysis/' + id }];
  });
}

function prompt({ brief, sections, files }, stage, checks, template, steamReviews, folder) {
  const previous = ['strategy', 'preferences', 'opportunities', 'comparison', 'conclusion'].includes(stage) ? sections : undefined;
  let input = JSON.stringify({ brief, files, domains: checks, previous, steamReviews });
  // Antigravity passes the prompt on the command line. Keep large inputs intact on every OS.
  if (folder && Buffer.byteLength(input) > 16 * 1024) {
    fs.writeFileSync(path.join(folder, 'input.json'), input, { flag: 'wx' });
    input = 'Read all research inputs from ./input.json in this run folder. Read in parts as needed.';
  }
  let task = template('analysis-' + stage, {});
  if (stage === 'strategy' || stage === 'opportunities' || stage === 'conclusion') {
    task += '\nAlso include "highlights":{"takeaway":"the decisive finding and why","nextStep":"specific first action or experiment","confidence":"key uncertainty or condition"} in the same object. One short sentence each in the language of the brief, at most 140 characters. Preserve critical thresholds and caveats from the full answer.';
  }
  if (stage === 'strategy' || stage === 'opportunities') task += '\n' + template('analysis-economics', {});
  return template(brief.mode === 'decision' ? 'analysis-decision' : 'analysis', { date: new Date().toISOString().slice(0, 10), profile: profiles[brief.type],
    task, input });
}

function section(answer, checks) {
  const value = JSON.parse(answer.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an analysis section.');
  if (checks) value.domains = checks;
  return value;
}

module.exports = { jobs, domains, lookup, prompt, section };
