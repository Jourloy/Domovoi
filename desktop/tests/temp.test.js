const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const temp = require('../src/temp');

test('a start removes the folders of an app that is gone and keeps those of a running one', async () => {
  const mine = temp.create();
  const gone = mine.replace(`-${process.pid}-`, `-${spawnSync(process.execPath, ['-e', '']).pid}-`);
  try {
    fs.mkdirSync(gone);
    fs.writeFileSync(path.join(gone, '0.jpg'), 'photo');
    await temp.sweep();
    assert.ok(!fs.existsSync(gone));
    assert.ok(fs.existsSync(mine));
  } finally {
    await temp.remove(mine);
    await temp.remove(gone);
  }
});
