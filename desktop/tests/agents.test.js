const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

// The agents read the owner's settings from the home folder, which is fixed when the module loads.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'domovoi-agents-'));
process.env.HOME = home;
delete process.env.ANTHROPIC_MODEL;
delete process.env.CLAUDE_CODE_EFFORT_LEVEL;
const { claude, codex, antigravity } = require('../src/agents');

const write = (file, text) => {
  fs.mkdirSync(path.dirname(path.join(home, file)), { recursive: true });
  fs.writeFileSync(path.join(home, file), text);
};

test('without settings no agent knows its default', () => {
  for (const agent of [claude, codex, antigravity]) assert.deepEqual(agent.defaults(), { model: '', effort: '' });
});

test('claude names the model it runs on as it starts', () => {
  assert.deepEqual(claude.parser()({ type: 'system', subtype: 'init', model: 'claude-opus-5-5' }), { model: 'claude-opus-5-5' });
});

test('codex takes the top of config.toml, and the effort of its model from the cache', () => {
  write('.codex/config.toml', 'model = "gpt-a"\n\n[profiles.fast]\nmodel = "gpt-b"\nmodel_reasoning_effort = "low"\n');
  write('.codex/models_cache.json', JSON.stringify({ models: [{ slug: 'gpt-a', default_reasoning_level: 'medium' }, { slug: 'gpt-c', default_reasoning_level: 'low' }] }));
  assert.deepEqual(codex.defaults(), { model: 'gpt-a', effort: 'medium' });
  assert.equal(codex.defaults('gpt-c').effort, 'low', 'of the model asked for');
  write('.codex/config.toml', 'model_reasoning_effort = "xhigh"\nmodel = "gpt-a"\n');
  assert.deepEqual(codex.defaults(), { model: 'gpt-a', effort: 'xhigh' });
});

test('claude takes the model of settings.json, and ANTHROPIC_MODEL before it', () => {
  write('.claude/settings.json', JSON.stringify({ model: 'opus' }));
  assert.deepEqual(claude.defaults(), { model: 'opus', effort: '' });
  process.env.ANTHROPIC_MODEL = 'sonnet';
  assert.equal(claude.defaults().model, 'sonnet');
  delete process.env.ANTHROPIC_MODEL;
  write('.claude/settings.json', JSON.stringify({ effortLevel: 'high' }));
  assert.deepEqual(claude.defaults(), { model: '', effort: 'high' });
});

// What the CLIs print when the subscription's limit is used up: Claude Code 2.1.325 and Codex 0.166.0 against a server that
// answers 429, Antigravity by the texts of agy 1.6.1.
const last = (agent, events) => events.map(agent.parser()).findLast((out) => out.result).result;
const info = (extra) => ({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1797736159, rateLimitType: 'five_hour', isUsingOverage: false, ...extra } });
const refusal = { type: 'result', subtype: 'success', is_error: true, api_error_status: 429, result: "You've hit your 5-hour limit · resets 6:09am (Europe/Moscow)" };

test('claude says when its limit resets, and other failures are not the limit', () => {
  assert.deepEqual(last(claude, [info(), { ...refusal, api_error: 'usage_limit_reached' }]), { ok: false, limit: { until: 1797736159000 } });
  assert.deepEqual(last(claude, [info(), refusal]).limit, { until: 1797736159000 }, 'a version without api_error');
  assert.deepEqual(last(claude, [info({ resetsAt: undefined }), refusal]).limit, { until: null });
  assert.equal(last(claude, [refusal]).limit, undefined, 'a busy server');
  assert.equal(last(claude, [info(), info({ status: 'allowed' }), refusal]).limit, undefined);
  assert.equal(last(claude, [info(), { type: 'result', is_error: true, subtype: 'error_during_execution' }]).limit, undefined);
  assert.equal(last(claude, [info(), { type: 'result', is_error: false, result: 'Done' }]).limit, undefined, 'went on with usage credits');
});

test('each agent tells its tokens apart: new ones, read from the cache and written', () => {
  const told = (agent, events) => events.map(agent.parser()).flatMap((out) => out.spent ?? out.total ?? []);
  const message = (id, usage) => ({ type: 'assistant', message: { id, content: [], usage } });
  const usage = { input_tokens: 2, cache_creation_input_tokens: 10, cache_read_input_tokens: 100, output_tokens: 1 };
  assert.deepEqual(told(claude, [message('a', usage), message('b', usage), message('a', usage), { type: 'result', usage: { ...usage, output_tokens: 50 } }]),
    [{ input: 12, cached: 100, output: 0 }, { input: 12, cached: 100, output: 0 }, { input: 0, cached: 0, output: 50 }], 'a message comes in several events');
  assert.deepEqual(told(codex, [{ type: 'turn.completed', usage: { input_tokens: 100, cached_input_tokens: 80, output_tokens: 5 } }]), [{ input: 20, cached: 80, output: 5 }]);
  const step = { step_index: 1, step_type: 'agent_response', state: 'DONE', usage: { input_tokens: 7, cache_read_tokens: 70, output_tokens: 3 } };
  assert.deepEqual(told(antigravity, [{ event: 'step_update', step_update: step }, { event: 'result', result: { status: 'SUCCESS', usage: { input_tokens: 900, cache_read_tokens: 9000 } } }]),
    [{ input: 7, cached: 70, output: 3 }], 'its result is of the whole conversation');
});

test('codex gives the time in words, local and without seconds', () => {
  const failed = (message) => last(codex, [{ type: 'turn.started' }, { type: 'error', message }, { type: 'turn.failed', error: { message } }]);
  const hit = 'You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at ';
  assert.equal(failed(`${hit}6:09 AM.`).limit.until, new Date().setHours(6, 10, 0, 0));
  assert.equal(failed(`${hit}12:30 PM.`).limit.until, new Date().setHours(12, 31, 0, 0));
  assert.equal(failed(`${hit}Dec 23rd, 2026 5:22 AM.`).limit.until, new Date(2026, 11, 23, 5, 23).getTime());
  assert.deepEqual(failed('You’ve hit your usage limit.').limit, { until: null });
  assert.equal(failed('stream disconnected before completion').limit, undefined);
});

test('a long prompt goes through stdin: Windows refuses a command line over 32,767 characters', () => {
  const prompt = 'x'.repeat(40_000);
  for (const agent of [claude, codex, antigravity]) {
    const cmd = agent.command({ bin: 'agent', prompt, mode: Object.keys(agent.modes)[0], system: 'rules', folder: home, runDir: home, session: 's' });
    assert.ok(cmd.stdin.endsWith(prompt), agent.name);
    assert.ok(cmd.args.join(' ').length < 10_000, agent.name);
  }
});

test('antigravity asks for its quota: the group of models that is back first', { skip: process.platform === 'win32' }, async () => {
  const result = (error) => last(antigravity, [{ event: 'result', result: { status: 'ERROR', error } }]);
  for (const error of ["You've reached your weekly quota limit. Resets in 3h.", 'individual quota reached', '5-hour usage limit reached', 'You have exhausted your quota on this model.']) assert.deepEqual(result(error).limit, { until: null }, error);
  assert.equal(result('transport error (HTTP 503)').limit, undefined);
  const group = (...buckets) => ({ buckets: buckets.map(([remaining_fraction, reset_time]) => ({ remaining_fraction, reset_time })) });
  const groups = [group([0, '2026-12-26T21:51:41Z'], [0, '2026-12-20T06:13:33Z']), group([0, '2026-12-21T10:00:00Z'], [0.4, '2026-12-20T06:00:00Z'])];
  const agy = path.join(home, 'agy');
  write('agy', `#!${process.execPath}\nconsole.log(${JSON.stringify(JSON.stringify({ command: { data: { groups } } }))})`);
  fs.chmodSync(agy, 0o755);
  assert.equal(await antigravity.resetsAt(agy), Date.parse('2026-12-21T10:00:00Z'));
  assert.equal(await antigravity.resetsAt(path.join(home, 'nothing')), null);
});
