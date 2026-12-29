const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');

// The runner keeps its files in Electron's folder: here it is a temporary one.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-match-'));
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? { app: { getPath: () => home, getVersion: () => '0.0.0' }, safeStorage: {} } : load(name, ...rest));
const { Runner } = require('../src/runner');
after(() => fs.rmSync(home, { recursive: true }));

const prompts = path.join(__dirname, '../prompts');
const script = path.join(prompts, 'match.py');
const blender = ['blender', '/Applications/Blender.app/Contents/MacOS/Blender'].find((x) => spawnSync(x, ['--version']).status === 0);

test('those who draw, build and check a model get the path of the script that measures it', () => {
  const r = Object.assign(new Runner(prompts), { state: { pending: {} } });
  const vars = { id: 'DOM-1', title: 'Pod', project: 'Game', command: 'model', focus: 'model', name: 'Silhouette', check: 'Compare.' };
  for (const job of [{ template: 'model-references', kind: 'model' }, { template: 'model-modeling', kind: 'model' }, { template: 'evaluate', kind: 'evaluation' }]) {
    const text = r.task({ ...job, staged: 'model', vars });
    assert.ok(text.includes(`--python "${script}" -- match.json`), job.template);
    assert.ok(!text.includes('{{'), job.template);
  }
  assert.ok(fs.existsSync(script));
});

test('the script passes a model that is like its drawings and names what is wrong with another', { skip: !blender && 'no Blender here' }, () => {
  const dir = path.join(home, 'drawings');
  fs.mkdirSync(dir);
  const run = (blend, python, ...args) => execFileSync(blender, ['--background', '--factory-startup', ...blend, '--python-exit-code', '1', '--python', python, '--', ...args], { cwd: dir, stdio: 'pipe' });
  const report = (task, ...blend) => {
    run(blend, script, task);
    return fs.readFileSync(path.join(dir, 'match.txt'), 'utf8');
  };
  run([], path.join(__dirname, 'match.py'), dir);

  assert.match(report('match.json'), /Everything measured is within 3%/);
  assert.match(report('match.json', 'good.blend'), /Everything measured is within 3%/);
  for (const view of ['front', 'right', 'top', 'key']) assert.ok(fs.existsSync(path.join(dir, `match-${view}.png`)), view);

  const bad = report('bad.json', 'bad.blend');
  assert.match(bad, /OFF {2}model: its depth is 0\.600, in the card 0\.800/);
  assert.match(bad, /OFF {2}model: width : depth : height is 1\.00 : 0\.60 : 1\.00 in the model and 1\.00 : 0\.80 : 1\.00 in the sheet/);
  assert.match(bad, /OFF {2}front: the model lacks a piece 14% of the width by 20% of the height/, 'the thin foot');
  assert.match(bad, /OFF {2}key art: the object is 3[234]% deeper there than in the model/);
});
