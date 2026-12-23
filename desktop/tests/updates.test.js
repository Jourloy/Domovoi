const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { newer, feed } = require('../src/updates');

const FEED = require('../package.json').build.publish.url;
const VERSION = 'https://github.com/Jourloy/Domovoi/releases/download';
const run = (site) => JSON.parse(execFileSync(process.execPath, [path.join(__dirname, 'main-stub.js'), site], { encoding: 'utf8', timeout: 30_000 }).split('\n').at(-1));

test('on a server of its owner the app waits for the word and takes the version of the server', () => {
  const { alone, offered, agreed } = run('https://domovoi.example.com');
  assert.deepEqual(new Set(alone), new Set([`feed ${VERSION}/v0.9.0`]));
  assert.equal(offered, '0.9.0');
  assert.deepEqual(agreed, ['check', 'download', 'install']);
});

test('on our site the app updates by itself, and before the first sign-in it waits', () => {
  assert.deepEqual(run('https://domovoi.jourloy.com'), { alone: [`feed ${FEED}`, 'check and download'], offered: '', agreed: [] });
  assert.deepEqual(run(''), { alone: [`feed ${FEED}`], offered: '', agreed: [] });
});

test('the app moves only to a greater version of its server', () => {
  assert.ok(newer('0.8.0', '0.7.14'));
  assert.ok(newer('0.7.14', '0.7.2'));
  assert.ok(!newer('0.7.14', '0.7.14'));
  assert.ok(!newer('0.7.2', '0.7.14'));
  assert.ok(!newer('dev', '0.7.14'));
  assert.ok(!newer(null, '0.7.14')); // our site, or a server older than this
});

test('the files of a version are found from its own manifest', () => {
  const { GenericProvider } = require('electron-updater/out/providers/GenericProvider');
  const files = (version, url) => new GenericProvider(feed(version), {}, { platform: 'darwin' }).resolveFiles({ files: [{ url, sha512: 'x' }] })[0].url.href;
  const file = 'Domovoi-0.8.0-mac-arm64.zip';
  assert.equal(files('0.8.0', file), `${VERSION}/v0.8.0/${file}`);
  assert.equal(files('', file), `${FEED}/${file}`);
});
