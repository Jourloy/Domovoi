// The raw output of the agents' CLIs, one file per issue and agent, appended run after run.
const fs = require('fs');
const path = require('path');

const KEEP_MS = 14 * 24 * 60 * 60_000; // after its last run

// Pictures an agent looked at come inside the events as base64 and took three quarters of the logs. Nothing reads them there.
const DATA = /^(data:[^,]{1,100},)?[A-Za-z0-9+/=\r\n]+$/;
function slim(line) {
  if (line.length < 4000) return line;
  try {
    return JSON.stringify(JSON.parse(line), (_, v) => (typeof v === 'string' && v.length > 2000 && DATA.test(v) ? `[${Math.round(v.length / 1000)} KB of data]` : v));
  } catch {
    return line;
  }
}

// runs.jsonl, the history, is not among them: it stays.
function clean(dir, now = Date.now()) {
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl'))) {
    const file = path.join(dir, name);
    try {
      if (now - fs.statSync(file).mtimeMs > KEEP_MS) fs.rmSync(file);
    } catch {} // open in another program: the next cleaning takes it
  }
}

module.exports = { KEEP_MS, slim, clean };
