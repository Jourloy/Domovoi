const assert = require('node:assert/strict');
const http = require('node:http');
const { test } = require('node:test');

const { CLOUD, reach, serverOrigin } = require('../src/connect');
const { DomovoiApp } = require('../src/domovoi');

const serve = async (status, body) => {
  const server = http.createServer((_, res) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body)));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, site: `http://127.0.0.1:${server.address().port}` };
};

test('the address of a server becomes its origin, and keys go over https only', () => {
  assert.equal(serverOrigin('  '), CLOUD);
  assert.equal(serverOrigin('domovoi.example.com'), 'https://domovoi.example.com');
  assert.equal(serverOrigin('https://Domovoi.example.com:8443/login?next=/'), 'https://domovoi.example.com:8443');
  assert.equal(serverOrigin('http://localhost:3036'), 'http://localhost:3036');
  assert.throws(() => serverOrigin('http://domovoi.example.com'), /https/);
  assert.throws(() => serverOrigin('ftp://domovoi.example.com'));
  assert.throws(() => serverOrigin('not a server'), /address/);
});

test('the browser opens only where Domovoi answers', async () => {
  const right = await serve(401, { code: 'unauthorized' });
  const wrong = await serve(200, { hello: 'world' });
  try {
    await reach(right.site);
    await assert.rejects(reach(wrong.site), /does not answer/);
    await assert.rejects(reach('http://127.0.0.1:1'), /does not answer/);
  } finally {
    right.server.close();
    wrong.server.close();
  }
});

test('a server older than the app is told apart from a broken one', async () => {
  const me = { user: { id: 'u', name: 'Codex' }, workspaces: [{ slug: 'home' }] };
  const old = await serve(200, { ...me, api: 0 });
  const ours = await serve(200, me); // before the number came
  try {
    await assert.rejects(new DomovoiApp(old.site, 'dmv_x').viewer(), /older than this app/);
    assert.equal((await new DomovoiApp(ours.site, 'dmv_x').viewer()).name, 'Codex');
  } finally {
    old.server.close();
    ours.server.close();
  }
});
