const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const mcp = require('../src/mcp');

const free = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const reach = (port) => fetch(`http://127.0.0.1:${port}/claude`, { method: 'GET' }).then((r) => r.status, () => 'refused');

test('the owner turns the server off and moves it to another port', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-mcp-port-'));
  const [first, second] = [await free(), await free()];
  try {
    await mcp.start({}, dir, first);
    assert.ok(mcp.running());
    assert.equal(mcp.url('claude'), `http://127.0.0.1:${first}/claude`);
    assert.equal(await reach(first), 405);

    await mcp.stop();
    assert.ok(!mcp.running());
    assert.equal(await reach(first), 'refused');
    assert.equal(mcp.url('codex'), `http://127.0.0.1:${first}/codex`); // the address stays known while it is off

    await mcp.start({}, dir, second);
    assert.equal(await reach(second), 405);
    assert.equal(mcp.url('claude'), `http://127.0.0.1:${second}/claude`);

    const taken = net.createServer();
    await new Promise((resolve) => taken.listen(first, '127.0.0.1', resolve));
    await mcp.stop();
    await assert.rejects(mcp.start({}, dir, first));
    assert.equal(mcp.error(), `Port ${first} is taken by another program`);
    assert.ok(!mcp.running());
    await new Promise((resolve) => taken.close(resolve));
  } finally {
    await mcp.stop();
    fs.rmSync(dir, { recursive: true });
  }
});
