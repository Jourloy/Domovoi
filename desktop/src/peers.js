// How apps of one workspace talk to each other over a local network (docs/api.md, "Test builds"). Each app has a certificate of
// its own, made at its start, and the site passes on only its fingerprint: both sides show theirs and go no further with
// anybody else. No secret goes through the site, and nothing listens until there is something to get.
const { createHash, generateKeyPairSync, sign } = require('crypto');
const http = require('http');
const https = require('https');
const os = require('os');
const tls = require('tls');

const DIAL_MS = 5000;
const SILENCE_MS = 60_000; // the network is gone, or the other computer is asleep

const der = (tag, ...parts) => {
  const body = Buffer.concat(parts);
  const size = [];
  for (let n = body.length; n; n >>= 8) size.unshift(n & 255);
  return Buffer.concat([Buffer.from(body.length < 128 ? [tag, body.length] : [tag, 128 + size.length, ...size]), body]);
};
const seq = (...parts) => der(0x30, ...parts);

// A self-signed X.509 certificate: Node can read them but not make them. Its names and dates mean nothing here, only its key does.
function identity() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const ecdsaWithSha256 = seq(der(0x06, Buffer.from('2a8648ce3d040302', 'hex')));
  const name = seq(der(0x31, seq(der(0x06, Buffer.from('550403', 'hex')), der(0x0c, Buffer.from('domovoi')))));
  const dates = seq(der(0x17, Buffer.from('200101000000Z')), der(0x17, Buffer.from('491231235959Z')));
  const body = seq(der(0xa0, der(0x02, Buffer.from([2]))), der(0x02, Buffer.from([1])), ecdsaWithSha256, name, dates, name, publicKey.export({ type: 'spki', format: 'der' }));
  const raw = seq(body, ecdsaWithSha256, der(0x03, Buffer.from([0]), sign('sha256', body, privateKey)));
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: `-----BEGIN CERTIFICATE-----\n${raw.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`,
    fingerprint: createHash('sha256').update(raw).digest('hex'),
  };
}

const shown = (socket) => {
  const { raw } = socket.getPeerCertificate() ?? {};
  return raw ? createHash('sha256').update(raw).digest('hex') : '';
};

// Where other computers of the local network find this one.
const isLocal = (ip) => /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
const addresses = () => Object.values(os.networkInterfaces()).flat().filter((a) => a.family === 'IPv4' && !a.internal && isLocal(a.address)).map((a) => a.address);

// answer(request, response, fingerprint of who asks) gets only requests of those `knows` lets in. Resolves to the server.
function listen(me, knows, answer) {
  const server = https.createServer({ key: me.key, cert: me.cert, requestCert: true, rejectUnauthorized: false }, (req, res) => {
    const peer = shown(req.socket);
    if (!knows(peer)) return req.socket.destroy();
    answer(req, res, peer).catch((e) => {
      if (!res.headersSent) res.writeHead(500).end(JSON.stringify({ message: e.message }));
      else req.socket.destroy();
    });
  });
  server.requestTimeout = 0; // a game takes a while
  server.setTimeout(SILENCE_MS);
  return new Promise((resolve, reject) => server.once('error', reject).listen(0, '0.0.0.0', () => resolve(server)));
}

function connect(me, address, { port, peer }, signal) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: address, port, key: me.key, cert: me.cert, rejectUnauthorized: false, signal });
    const fail = (e) => {
      socket.destroy();
      reject(e);
    };
    const timer = setTimeout(() => fail(new Error('No answer')), DIAL_MS);
    socket.once('error', fail);
    socket.once('close', () => clearTimeout(timer));
    socket.once('secureConnect', () => {
      clearTimeout(timer);
      if (shown(socket) !== peer) return fail(new Error('Another program answers there'));
      socket.setTimeout(SILENCE_MS, () => socket.destroy(new Error('The connection was lost')));
      resolve(socket);
    });
  });
}

// Resolves to { ask, close } on one connection to whichever address answers with the right certificate.
// ask(method, path, body: a string or { stream, size }) resolves to what is answered.
async function dial(me, to, signal) {
  const tries = to.addresses.map((address) => connect(me, address, to, signal));
  const socket = await Promise.any(tries);
  for (const other of tries) other.then((s) => s !== socket && s.destroy(), () => {});
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  agent.createConnection = () => socket;
  const ask = (method, path, body = '') =>
    new Promise((resolve, reject) => {
      const size = body.stream ? body.size : Buffer.byteLength(body);
      const req = http.request({ agent, method, path, headers: { 'Content-Length': size } }, (res) => {
        const parts = [];
        res.on('data', (d) => parts.push(d)).on('error', reject).on('end', () => {
          const text = Buffer.concat(parts).toString();
          const json = text ? JSON.parse(text) : null;
          if (res.statusCode === 200) resolve(json);
          else reject(Object.assign(new Error(json?.message ?? `The other computer answered ${res.statusCode}`), { status: res.statusCode }));
        });
      });
      req.on('error', reject);
      if (!body.stream) return void req.end(body);
      body.stream.on('error', (e) => req.destroy(e));
      body.stream.pipe(req);
    });
  return { ask, close: () => socket.destroy() };
}

module.exports = { identity, addresses, listen, dial, isLocal };
