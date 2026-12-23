// `domovoi` in the shell of an agent the app started: hands the command to the app through the run's folder
// (see commands.js) and prints the answer. Uses only built-in modules so standalone Node can run it too.
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TIMEOUT = 90000;
const FILES_TIMEOUT = 60 * 60000; // a video or files, sent or brought here
const HEAVY_USAGE = 'domovoi heavy [--slots N | --exclusive] [--limit MIN] -- PROGRAM [ARGS...]    N: 1-8; MIN: 1-240, can only shorten the owner\'s limit';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function finish(text, code) {
  process.exitCode = code;
  process.stdout.write(`${text}\n`);
}

async function main() {
  const dir = process.env.DOMOVOI_RUN;
  if (!dir) throw new Error('This command works only in a run that the Domovoi app started.');
  const args = process.argv.slice(2);
  if (args[0] === 'heavy') return heavy(dir, args.slice(1)); // the rest is the program's own: --file and the like too
  let input;
  const i = args.indexOf('--file');
  if (i >= 0) {
    const [, file] = args.splice(i, 2);
    if (!file) throw new Error('--file needs a path, or - for stdin.');
    // Read here, with the agent's own rights, not the app's.
    input = fs.readFileSync(file === '-' ? 0 : file, 'utf8').replace(/^﻿/, '').trimEnd();
  }
  const m = args.indexOf('--movie') + 1;
  if (m && args[m]) {
    args[m] = path.resolve(args[m]); // the app works in another folder
    fs.accessSync(args[m], fs.constants.R_OK);
  }
  // Copied here, with the agent's own rights: the app takes these files only from the run's folder.
  const files = [];
  for (let at; (at = args.indexOf('--attach')) >= 0; ) {
    const [, file] = args.splice(at, 2);
    if (!file) throw new Error('--attach needs a path.');
    const copy = randomUUID();
    fs.copyFileSync(file, path.join(dir, copy), fs.constants.COPYFILE_FICLONE);
    files.push({ path: file, copy });
  }
  const { ok, text } = await ask(dir, { args, input, files }, m || files.length || ['video', 'model', 'build'].includes(args[0]) ? FILES_TIMEOUT : TIMEOUT);
  finish(text, ok ? 0 : 1);
}

async function ask(dir, body, timeout) {
  const request = path.join(dir, randomUUID());
  fs.writeFileSync(request, JSON.stringify(body));
  fs.renameSync(request, `${request}.request`); // the app sees it only once it is whole
  const answer = `${request}.answer`;
  for (const end = Date.now() + timeout; Date.now() < end; ) {
    if (fs.existsSync(answer)) {
      const reply = JSON.parse(fs.readFileSync(answer, 'utf8'));
      fs.rmSync(answer, { force: true });
      return reply;
    }
    await sleep(50);
  }
  throw new Error('The Domovoi app did not answer.');
}

// Waits for a place in the computer's queue of heavy programs (docs/heavy-queue.md), then runs the program here,
// with the agent's own rights, and ends with its exit code; 124 when it ran past its limit.
async function heavy(dir, args) {
  const end = args.indexOf('--');
  const options = end < 0 ? args : args.slice(0, end);
  const command = end < 0 ? [] : args.slice(end + 1);
  const exclusive = options.includes('--exclusive');
  // Takes the option out, so that only unknown ones are left; null when its number is wrong.
  const number = (name, usual, max) => {
    const at = options.indexOf(name);
    if (at < 0) return usual;
    const n = Number(options.splice(at, 2)[1]);
    return Number.isInteger(n) && n >= 1 && n <= max ? n : null;
  };
  const asked = number('--limit', 240, 240);
  const slots = number('--slots', 1, 8);
  if (!command.length || !asked || !slots || !options.every((o) => o === '--exclusive')) throw new Error(`Usage: ${HEAVY_USAGE}`);
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(command[0])) throw new Error('domovoi heavy runs a program, not a .cmd or .bat script: give the .exe.');
  const token = randomUUID();
  const program = path.basename(command[0]);
  const call = async (kind, extra) => {
    const { ok, text, data } = await ask(dir, { heavy: kind, token, ...extra }, TIMEOUT);
    if (!ok) throw new Error(text);
    return data;
  };
  let place;
  for (let told = 0; ; await sleep(2000)) {
    place = await call('take', { slots, exclusive, program, limit: asked });
    if (place.granted) break;
    if (Date.now() - told < 60000) continue;
    told = Date.now();
    const who = place.running.map((r) => `${r.run} runs ${r.program} for ${Math.round(r.seconds / 60)} min`).join(', ');
    process.stdout.write(`domovoi: waiting for ${exclusive ? 'all heavy slots' : slots > 1 ? `${slots} heavy slots` : 'a heavy slot'}, ${place.position} in line${who ? `; ${who}` : ''}\n`);
  }
  // The owner's limit on the site; --limit can only make it shorter.
  const limit = Math.min(asked, place.minutes);
  const started = Date.now();
  // Not detached: the program stays in the agent's process group, so stopping the run stops it too.
  const child = spawn(command[0], command.slice(1), { stdio: 'inherit' });
  const stop = (signal) => {
    try {
      child.kill(signal);
    } catch {}
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop(signal));
  let limited = false;
  const limiter = setTimeout(() => {
    limited = true;
    process.stdout.write(`domovoi: ${program} ran past its limit of ${limit} min, stopping it\n`);
    stop('SIGTERM');
    setTimeout(() => stop('SIGKILL'), 20000).unref();
  }, limit * 60000);
  const beat = setInterval(() => call('beat').catch(() => {}), 10000);
  const code = await new Promise((resolve) => {
    child.on('error', (e) => {
      process.stdout.write(`domovoi: could not start ${command[0]}: ${e.message}\n`);
      resolve(127);
    });
    child.on('exit', (c, signal) => resolve(limited ? 124 : (c ?? 128 + (os.constants.signals[signal] ?? 0))));
  });
  clearTimeout(limiter);
  clearInterval(beat);
  await call('done', { code, seconds: Math.round((Date.now() - started) / 1000) }).catch(() => {});
  process.exitCode = code;
}

main().catch((e) => finish(`Error: ${e.message}`, 1));
