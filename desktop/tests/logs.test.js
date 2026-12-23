const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { KEEP_MS, slim, clean } = require('../src/logs');

test('a log keeps the words of an event and not its pictures', () => {
  const picture = Buffer.alloc(9000, 7).toString('base64');
  const text = 'A long answer, with spaces. '.repeat(400);
  const event = (data) => ({ type: 'user', message: { content: [{ type: 'image', source: { type: 'base64', data } }, { type: 'text', text }] }, tool_use_result: { file: { base64: data } } });
  assert.deepEqual(JSON.parse(slim(JSON.stringify(event(picture)))), event('[12 KB of data]'));
  assert.equal(JSON.parse(slim(JSON.stringify({ url: `data:image/png;base64,${picture}` }))).url, '[12 KB of data]');
  const broken = `{"data":"${picture}`;
  assert.equal(slim(broken), broken);
});

test('logs go two weeks after their last run; other files stay', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-logs-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const now = Date.now();
  const put = (name, age) => {
    fs.writeFileSync(path.join(dir, name), '{}\n');
    fs.utimesSync(path.join(dir, name), new Date(now - age), new Date(now - age));
  };
  put('DOM-1.claude.jsonl', KEEP_MS + 60_000);
  put('DOM-2.codex.jsonl', KEEP_MS - 60_000);
  put('notes.txt', KEEP_MS * 2);
  clean(dir, now);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['DOM-2.codex.jsonl', 'notes.txt']);
});
