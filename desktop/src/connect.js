// Signing in through the browser: the site asks the owner to confirm and sends a one-time code to a
// server on this computer's loopback address; the code, with a secret that never left the app, is traded
// for the agents' keys (the same shape as OAuth for native apps with PKCE).
const http = require('http');
const { createHash, randomBytes } = require('crypto');
const { t } = require('./ui/language');

const CLOUD = 'https://domovoi.jourloy.com';
const TIMEOUT = 15 * 60 * 1000; // a new owner may have to register and make a workspace first
let cancelCurrent = null;

// The origin of the server a person typed; nothing typed means ours. Agents' keys go there, so it has to be https,
// except on this very computer.
function serverOrigin(text) {
  const typed = text.trim();
  if (!typed) return CLOUD;
  let url;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(typed) ? typed : `https://${typed}`);
  } catch {
    throw new Error(t('Enter the address of the server, such as domovoi.example.com'));
  }
  const here = url.hostname === 'localhost' || url.hostname.endsWith('.localhost') || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(here && url.protocol === 'http:')) throw new Error(t('The server needs an https address: the keys of your agents go through it'));
  return url.origin;
}

// Whether Domovoi answers there, before the browser opens a page that may be anything.
async function reach(site) {
  const answer = await fetch(`${site}/api/v1/me`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
  const json = await answer?.json().catch(() => null);
  if (json?.code !== 'unauthorized') throw new Error(t('Domovoi does not answer at {site}. Check the address and that the server is running', { site }));
}

// site: the Domovoi site's origin; names: the agents to connect; computer: what the site is told of this one; open(url) shows the page in the browser.
// Resolves to { user, workspace, agents: [{ agent, key }] }, the agents in the order of names.
async function signIn(site, names, computer, open) {
  cancelSignIn();
  const state = randomBytes(32).toString('hex');
  const verifier = randomBytes(32).toString('hex');
  let settle;
  const done = new Promise((resolve, reject) => (settle = { resolve, reject }));

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method !== 'GET' || url.pathname !== '/callback' || url.searchParams.get('state') !== state) return res.writeHead(404).end();
    const say = (text) => res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(`${text} ${t('You can close this tab.')}`);
    const code = url.searchParams.get('code');
    if (!code) {
      say(t('Domovoi was not connected.'));
      return settle.reject(new Error(t('Sign-in was cancelled in the browser')));
    }
    try {
      const answer = await fetch(`${site}/api/v1/connections/exchange`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${code}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ verifier, computer }),
      });
      const json = await answer.json().catch(() => null);
      if (!answer.ok) throw new Error(json?.message ?? t('Domovoi answered {status}', { status: answer.status }));
      res.writeHead(302, { Location: `${site}/connect?done=1` }).end();
      settle.resolve(json);
    } catch (e) {
      say(t('Domovoi could not be connected: see its window.'));
      settle.reject(e);
    }
  });
  const cancel = () => settle.reject(new Error(t('Sign-in was cancelled')));
  cancelCurrent = cancel;
  const timer = setTimeout(() => settle.reject(new Error(t('Nobody confirmed the sign-in in the browser. Try again'))), TIMEOUT);
  try {
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    const query = new URLSearchParams({ port: server.address().port, state, challenge: createHash('sha256').update(verifier).digest('hex') });
    for (const name of names) query.append('agent', name);
    await open(`${site}/connect?${query}`);
    return await done;
  } finally {
    clearTimeout(timer);
    server.close();
    if (cancelCurrent === cancel) cancelCurrent = null;
  }
}

function cancelSignIn() {
  cancelCurrent?.();
}

module.exports = { CLOUD, serverOrigin, reach, signIn, cancelSignIn };
