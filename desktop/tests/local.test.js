const assert = require('node:assert/strict');
const { execFile, execFileSync, spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');
const { setTimeout: sleep } = require('node:timers/promises');
const { promisify } = require('node:util');
const { workload, buildKey } = require('../src/builds');
const { configure, definition, intercept } = require('../src/hooks');
const { Heavy } = require('../src/heavy');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi personal '));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const load = Module._load;
Module._load = (name, ...rest) => name === 'electron' ? { app: { getPath: () => dir, getVersion: () => '0.0.0' } } : load(name, ...rest);
const commands = require('../src/commands');
require('../src/store');
Module._load = load;
const bin = commands.install();
const cli = require.resolve('../src/cli');
const env = { ...process.env, DOMOVOI_RUN: '', DOMOVOI_BIN: bin };
const agents = ['codex', 'claude', 'antigravity'];
const event = (agent, command) => agent === 'antigravity'
  ? { toolCall: { name: 'run_command', args: { CommandLine: command, WaitMsBeforeAsync: 2000 } } }
  : { tool_name: 'Bash', tool_input: { command, timeout: 120000 } };

for (const agent of agents) {
  test(`${agent} adds and removes only its own hook, even when connected twice`, () => {
    const file = path.join(dir, agent, 'config.json');
    fs.mkdirSync(path.dirname(file));
    const other = { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'log' }] }], Stop: [] };
    const before = { unrelated: true, [agent === 'antigravity' ? 'mine' : 'hooks']: other };
    fs.writeFileSync(file, JSON.stringify(before));
    const set = (on) => configure(agent, bin, on, file).installed;
    assert.equal(set(), false);
    assert.equal(set(true), true);
    assert.equal(set(true), true);
    const config = JSON.parse(fs.readFileSync(file));
    const hooks = agent === 'antigravity' ? config['domovoi-heavy'] : config.hooks;
    assert.equal(hooks.PreToolUse.length, agent === 'antigravity' ? 1 : 2);
    assert.deepEqual(hooks.PreToolUse.at(-1), definition(agent, bin));
    assert.equal(set(false), false);
    assert.equal(set(false), false);
    assert.deepEqual(JSON.parse(fs.readFileSync(file)), before);
    fs.writeFileSync(file, '{broken');
    assert.throws(() => set(true));
    assert.equal(fs.readFileSync(file, 'utf8'), '{broken');
  });

  test(`${agent} rewrites a build in the user's own shell and leaves light and already wrapped commands alone`, () => {
    const hook = (text) => intercept(agent, "/some user's/bin", event(agent, text), false);
    for (const cmd of ['git status', 'echo "npm run build"', 'cargo --version', 'domovoi heavy -- cargo build', 'cat <<END\nnpm run build\nEND']) assert.deepEqual(hook(cmd), {});
    const reply = hook('cd app && CI=1 npm run build -- "a & b" && git status');
    const cmd = reply.overwrite?.CommandLine ?? reply.hookSpecificOutput.updatedInput.command;
    assert.equal(cmd, `cd app && CI=1 '/some user'\\''s/bin/domovoi' heavy --agent ${agent} -- npm run build -- "a & b" && git status`);
    if (agent !== 'antigravity') {
      assert.equal(reply.hookSpecificOutput.permissionDecision, agent === 'codex' ? 'allow' : undefined);
      assert.equal(reply.hookSpecificOutput.updatedInput.timeout, 120000);
    } else assert.deepEqual(Object.keys(reply), ['overwrite']);
    assert.deepEqual(hook(cmd), {});
    const win = 'C:\\Local Data\\bin';
    const input = event(agent, '& "C:\\Game Engine\\Godot.exe" --headless --export-release Win out.exe');
    if (agent === 'claude') input.tool_name = 'PowerShell';
    const result = intercept(agent, win, input, true);
    const script = result.overwrite?.CommandLine ?? result.hookSpecificOutput.updatedInput.command;
    assert.equal(script, `& '${win}\\domovoi.cmd' heavy --agent ${agent} --exclusive -- "C:\\Game Engine\\Godot.exe" --headless --export-release Win out.exe`);
    assert.match(definition(agent, win, true).hooks[0].command, /domovoi\.cmd["'] hook /);
  });
}

test('match tools and workloads, including Git Bash on Windows', () => {
  assert.deepEqual(intercept('claude', bin, { tool_name: 'Read', tool_input: { command: 'cargo build' } }), {});
  assert.match(intercept('claude', 'C:\\Data', event('claude', 'npm run build'), true).hookSpecificOutput.updatedInput.command, /^'C:\/Data\/domovoi' heavy/);
  for (const cmd of ['pnpm --filter ui build', 'npm.cmd run build', 'next build', 'cargo test', 'go build ./...', 'cmake --build out', 'Unity.exe -batchmode', 'UnrealEditor-Cmd.exe Game.uproject', 'pwsh -File Tools/Build.ps1', 'dotnet build', 'gradlew.bat assemble', 'make -j4']) {
    assert.equal(workload(cmd.split(' '))?.build, true, cmd);
  }
  assert.equal(workload(['blender', '-b']).build, false);
  assert.equal(workload(['npm', 'run', 'dev']), undefined);
});

test('the lock follows the checkout across aliases, subdirectories and explicit project paths', () => {
  const repo = path.join(dir, 'repo');
  const sub = path.join(repo, 'nested');
  const linked = path.join(dir, 'worktree');
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
  fs.mkdirSync(sub);
  fs.mkdirSync(linked);
  fs.writeFileSync(path.join(linked, '.git'), 'gitdir: ../repo/.git/worktrees/linked');
  fs.writeFileSync(path.join(sub, 'Cargo.toml'), '');
  fs.symlinkSync(repo, path.join(dir, 'alias'), 'junction');
  const key = buildKey(repo);
  assert.equal(buildKey(sub), key);
  assert.equal(buildKey(dir, ['--prefix', 'alias']), key);
  assert.equal(buildKey(dir, ['--prefix=alias']), key);
  assert.equal(buildKey(dir, ['--manifest-path', 'repo/nested/Cargo.toml']), key);
  assert.notEqual(buildKey(linked), key);
});

test('a checkout lock leaves slots free for other projects and releases on cancellation and expiry', () => {
  let now = 0;
  const q = new Heavy(() => 3, () => now);
  const take = (token, build) => q.take(token, { token, build, program: 'cargo' });
  assert.ok(take('a', 'project').granted);
  assert.ok(take('b', 'project').conflict);
  assert.ok(take('c', 'other').granted);
  assert.ok(take('d', 'project').conflict);
  q.done('b', 'b');
  q.release('a');
  assert.deepEqual(q.snapshot().running.map((e) => e.run), ['c', 'd']);
  now = 31000;
  assert.ok(take('e', 'project').granted);
});

async function until(check) {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await sleep(25);
  }
  assert.fail('Timed out waiting for the queue');
}

test('the installed hooks, personal sessions and a managed run share slots and checkout locks', { timeout: 20000 }, async (t) => {
  const q = new Heavy(() => 2);
  const stop = commands.serveLocal(q, bin);
  t.after(stop);
  const desk = commands.serve({ heavy: q.forRun('DOM-1', () => {}) });
  t.after(desk.stop);
  const run = (cwd, agent, program) => promisify(execFile)(process.execPath,
    [cli, 'heavy', '--build', ...(agent ? ['--agent', agent] : []), '--', process.execPath, '-e', program],
    { cwd, env: agent ? env : { ...env, DOMOVOI_RUN: desk.dir }, timeout: 12000 });
  for (const name of ['other', 'another']) fs.mkdirSync(path.join(dir, name));
  const wait = (name) => `const timer = setInterval(() => { if (require('fs').existsSync('go')) { clearInterval(timer); console.log('${name}') } }, 50); setTimeout(() => process.exit(2), 8000).unref()`;
  const first = run(dir, '', wait('done'));
  await until(() => q.list.length === 1);
  const second = run(dir, 'codex', 'console.log("second")');
  await until(() => q.list.length === 2);
  assert.ok(q.snapshot(true).waiting[0].conflict);
  const third = run(path.join(dir, 'other'), 'claude', wait('third'));
  await until(() => q.list.length === 3);
  const fourth = run(path.join(dir, 'another'), 'antigravity', 'console.log("fourth")');
  await until(() => q.list.length === 4);
  const personal = q.snapshot(true);
  assert.match(personal.running[1].run, /Claude Code/);
  assert.equal(personal.running[1].folder, 'other');
  assert.match(personal.waiting[1].run, /Antigravity/);
  assert.doesNotMatch(JSON.stringify(q.snapshot()), /Claude Code|other|Antigravity/);
  fs.writeFileSync(path.join(dir, 'other', 'go'), '');
  fs.writeFileSync(path.join(dir, 'go'), '');
  const [a, b, c, d] = await Promise.all([first, second, third, fourth]);
  assert.match(a.stdout, /done/);
  assert.match(b.stdout, /another build in this checkout.*\nsecond/);
  assert.equal(c.stdout.trim(), 'third');
  assert.match(d.stdout, /waiting for a heavy slot.*\nfourth/);
  assert.deepEqual(q.list, []);
});

test('cancelling a personal command withdraws it while waiting and stops a running build', { skip: process.platform === 'win32', timeout: 10000 }, async (t) => {
  const q = new Heavy(() => 1);
  t.after(commands.serveLocal(q, bin));
  for (const busy of [true, false]) {
    if (busy) q.take('DOM-1', { token: 'a', program: 'test' });
    const child = spawn(process.execPath, [cli, 'heavy', '--build', '--', process.execPath, '-e', 'console.log("started"); setTimeout(() => {}, 8000)'], { env });
    let out = '';
    child.stdout.on('data', (data) => { out += data; });
    const exit = new Promise((resolve) => child.on('exit', resolve));
    await until(() => out.includes(busy ? 'waiting' : 'started'));
    child.kill('SIGTERM');
    assert.equal(await exit, 143);
    assert.equal(q.list.length, busy ? 1 : 0);
    q.release('DOM-1');
  }
});

test('the personal directory accepts no tracker commands and closing Domovoi never starts a waiting program', async (t) => {
  const q = new Heavy(() => 1);
  const stop = commands.serveLocal(q, bin);
  t.after(stop);
  const file = path.join(fs.readFileSync(path.join(bin, 'queue'), 'utf8'), randomUUID());
  fs.writeFileSync(file + '.request', JSON.stringify({ args: ['issues'] }));
  await until(() => fs.existsSync(file + '.answer'));
  assert.equal(JSON.parse(fs.readFileSync(file + '.answer')).ok, false);
  q.take('DOM-1', { token: 'a', program: 'build' });
  const child = spawn(process.execPath, [cli, 'heavy', '--', process.execPath, '-e', 'console.log("started")'], { env });
  let out = '';
  child.stdout.on('data', (data) => { out += data; });
  const exit = new Promise((resolve) => child.on('exit', resolve));
  await until(() => out.includes('waiting'));
  stop();
  assert.equal(await exit, 1);
  assert.doesNotMatch(out, /started/);
  assert.throws(() => execFileSync(process.execPath, [cli, 'heavy', '--', process.execPath, '-v'], { env }), /Command failed/);
});

test('a hook invokes the installed launcher with the original arguments', { skip: process.platform === 'win32' }, async (t) => {
  const q = new Heavy(() => 1);
  t.after(commands.serveLocal(q, bin));
  const file = path.join(dir, 'build.sh');
  fs.writeFileSync(file, '#!/bin/sh\nprintf "%s" "$1"\nexit 7\n', { mode: 0o700 });
  for (const agent of agents) {
    const handler = definition(agent, bin).hooks[0].command;
    const input = JSON.stringify(event(agent, `"${file}" 'one & two'`));
    const invoke = (vars) => JSON.parse(execFileSync('/bin/sh', ['-c', handler], { input, env: vars }));
    assert.deepEqual(invoke({ ...env, DOMOVOI_RUN: dir }), {});
    const output = invoke(env);
    const cmd = output.overwrite?.CommandLine ?? output.hookSpecificOutput.updatedInput.command;
    await assert.rejects(promisify(execFile)('/bin/sh', ['-c', cmd], { env, cwd: dir }), (e) => e.code === 7 && e.stdout === 'one & two');
    assert.deepEqual(q.list, []);
  }
});

test('Windows hooks run from native client shells and queue a batch build with spaces in its path', { skip: process.platform !== 'win32' }, async (t) => {
  const q = new Heavy(() => 1);
  t.after(commands.serveLocal(q, bin));
  const file = path.join(dir, 'build.cmd');
  fs.writeFileSync(file, '@echo off\r\necho %~1\r\nexit /b 7\r\n');
  const ps = (command) => ['-NoProfile', '-NonInteractive', '-Command', command];
  for (const agent of agents) {
    const handler = definition(agent, bin).hooks[0].command;
    const input = event(agent, `& '${file}' 'two words'`);
    if (agent === 'claude') input.tool_name = 'PowerShell';
    const options = { env, input: JSON.stringify(input) };
    const reply = agent === 'claude' ? execFileSync('powershell.exe', ps(handler), options)
      : execFileSync('cmd.exe', ['/d', '/s', '/c', `"${handler}"`], { ...options, windowsVerbatimArguments: true });
    const output = JSON.parse(reply);
    const cmd = output.overwrite?.CommandLine ?? output.hookSpecificOutput.updatedInput.command;
    await assert.rejects(promisify(execFile)('powershell.exe', ps(`${cmd}; exit $LASTEXITCODE`), { env, cwd: dir }), (e) => e.code === 7 && e.stdout.trim() === 'two words');
    assert.deepEqual(q.list, []);
  }
});
