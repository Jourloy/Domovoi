// How each local agent CLI is started headless and how its JSON event stream reads.
// command() returns { bin, args, stdin, env }; parser() returns a function from one JSON event
// to { sessionId?, model?, lines?, spent?, total?, result? }, model = the one it really runs on, result = { ok }.
// spent = { input, cached, output }: the tokens of this step, to be added up, so that a run cut short is counted too; input is
// what was not read from the cache. Codex tells only the total of the whole thread, earlier runs in it included: total, of the
// same shape. Codex counts the cached part in its input; Claude and Antigravity give it apart.
// A run refused because the subscription's limit is used up has result.limit = { until }: when the limit resets, or null when
// the CLI does not say; resetsAt(), where an agent has it, asks then.
// Each agent reaches the Domovoi site with the `domovoi` command on its PATH (see commands.js), allowed in advance:
// nobody is there to approve it. connect: how the owner's own sessions of the CLI get the MCP server (see mcp.js).
const { randomUUID } = require('crypto');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const home = os.homedir();
const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};
const clip = (s, n = 160) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const tool = (name, arg) => `🔧 ${name} ${clip(arg, 120)}`.trim();
const isWin = process.platform === 'win32';
// On macOS and Linux a CLI is wherever PATH has it, ~/.local/bin by default (where their installers put them).
const onPath = (name) =>
  (process.env.PATH ?? '').split(path.delimiter).map((dir) => path.join(dir, name)).find((f) => fs.existsSync(f)) ?? path.join(home, '.local', 'bin', name);

const claude = {
  name: 'Claude',
  defaultBin: isWin ? path.join(home, '.local', 'bin', 'claude.exe') : onPath('claude'),
  efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
  modes: { auto: 'Auto: a classifier blocks risky actions', acceptEdits: 'File edits only', bypassPermissions: 'No checks' },
  connect: (url) => `claude mcp add --scope user --transport http domovoi ${url}`,
  newSession: () => randomUUID(), // Claude takes the id we give it
  models: async () => ['fable', 'opus', 'sonnet', 'haiku'],
  // What it starts with when Domovoi gives no model: the owner's ANTHROPIC_MODEL or the model of their settings.json.
  // Without them Claude picks by the account, which is not known here. The effort likewise.
  defaults() {
    const settings = readJson(path.join(home, '.claude', 'settings.json'));
    return { model: process.env.ANTHROPIC_MODEL || settings?.model || '', effort: process.env.CLAUDE_CODE_EFFORT_LEVEL || settings?.effortLevel || '' };
  },
  // The owner's own claude.ai Linear connector is switched off so Claude cannot write to Linear by mistake, and the MCP
  // server of their sessions because nobody can approve its tools here: the run has the `domovoi` command.
  // runDir: the `domovoi` command leaves files of the site there, which are outside the project.
  // untrusted: the run reads what a stranger wrote, so whatever mode the owner has chosen it gets nothing but reading files and
  // the `domovoi` command. The other agents have the nearest to it.
  command(options) {
    const { bin, prompt, session, resume, model, effort, mode, system, runDir, research, offline, untrusted } = options;
    const toolsUrl = !untrusted && options.toolsUrl;
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--add-dir', runDir, '--permission-mode', untrusted ? 'default' : mode, '--append-system-prompt', system];
    const analysisTools = options.analysisFiles ? 'Read,WebSearch' : 'WebSearch';
    if (options.analysis) args.push('--strict-mcp-config', '--restricted', '--tools', analysisTools);
    if (untrusted) args.push('--strict-mcp-config');
    if (toolsUrl) args.push('--mcp-config', JSON.stringify({ mcpServers: { game_tools: { type: 'http', url: toolsUrl } } }));
    args.push('--allowedTools', ...(research ? ['WebSearch'] : []), ...(toolsUrl ? ['mcp__game_tools'] : []), 'Bash(domovoi *)', ...(isWin ? ['PowerShell(domovoi *)'] : []), '--disallowedTools', 'mcp__claude_ai_Linear', 'mcp__domovoi', ...(offline || untrusted ? ['WebSearch', 'WebFetch'] : []), ...(untrusted ? ['Edit', 'Write', 'NotebookEdit'] : []));
    if (model) args.push('--model', model);
    if (effort) args.push('--effort', effort);
    args.push(...(resume ? ['--resume', session] : ['--session-id', session]));
    return { bin, args, stdin: prompt };
  },
  parser: () => {
    let rejected = null; // the last word on the subscription's limit, when it was a refusal
    const counted = new Set(); // a message comes in several events, each with the same usage
    return (ev) => {
      if (ev.type === 'system' && ev.subtype === 'init') return { model: ev.model };
      if (ev.type === 'rate_limit_event') {
        rejected = ev.rate_limit_info.status === 'rejected' ? ev.rate_limit_info : null;
        return {};
      }
      if (ev.type === 'assistant') {
        const lines = ev.message.content
          .map((b) => (b.type === 'text' ? `💭 ${clip(b.text)}` : b.type === 'tool_use' ? tool(b.name, b.input.command ?? b.input.file_path ?? b.input.pattern ?? b.input.description) : null))
          .filter(Boolean);
        const u = ev.message.usage;
        if (!u || counted.has(ev.message.id)) return { lines };
        counted.add(ev.message.id);
        // Its output is not known yet: the result has that of all messages since the one before.
        return { lines, spent: { input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), cached: u.cache_read_input_tokens ?? 0, output: 0 } };
      }
      if (ev.type === 'result') {
        const lines = ev.is_error ? [`⚠ ${clip(ev.result || ev.subtype)}`] : [];
        // A 429 without the refusal is a busy server, not the limit.
        const limited = ev.is_error && (ev.api_error === 'usage_limit_reached' || (ev.api_error_status === 429 && rejected));
        return { spent: { input: 0, cached: 0, output: ev.usage?.output_tokens ?? 0 }, result: { ok: !ev.is_error, ...(limited && { limit: { until: rejected?.resetsAt ? rejected.resetsAt * 1000 : null } }) }, lines, answer: ev.result };
      }
      return {};
    };
  },
};

// Codex tells of its limit only in words: "… try again at 6:09 AM.", or "… at Dec 23rd, 2026 5:22 AM." on another day. The time is
// local and without seconds, hence the minute on top.
function codexLimit(message = '') {
  if (!/hit your (usage limit|spend cap)|out of credits/i.test(message)) return null;
  const at = message.match(/try again at (.+?)\.?$/i)?.[1].replace(/(\d)(st|nd|rd|th)\b/, '$1') ?? '';
  const time = Date.parse(/^\d/.test(at) ? `${new Date().toDateString()} ${at}` : at);
  return { until: Number.isNaN(time) ? null : time + 60_000 };
}

const codex = {
  name: 'Codex',
  defaultBin: isWin
    ? path.join(process.env.APPDATA ?? '', 'npm', 'node_modules', '@openai', 'codex', 'node_modules', '@openai', 'codex-win32-x64', 'vendor', 'x86_64-pc-windows-msvc', 'bin', 'codex.exe')
    : onPath('codex'),
  efforts: ['low', 'medium', 'high', 'xhigh'],
  modes: { approve: 'Sandbox, escalations auto-reviewed', workspace: 'Project sandbox', full: 'No sandbox, no checks' },
  connect: (url) => `codex mcp add domovoi --url ${url}`,
  newSession: () => null, // Codex names the thread itself (thread.started)
  async models() {
    try {
      const cache = JSON.parse(fs.readFileSync(path.join(home, '.codex', 'models_cache.json'), 'utf8'));
      return cache.models.map((m) => m.slug);
    } catch {
      return [];
    }
  },
  // The model and effort of the top of config.toml; the effort falls back to what the models cache gives that
  // model, or the one asked for in its place.
  defaults(asked) {
    let config = '';
    try {
      config = fs.readFileSync(path.join(home, '.codex', 'config.toml'), 'utf8').split(/^\s*\[/m)[0];
    } catch {}
    const key = (name) => config.match(new RegExp(`^\\s*${name}\\s*=\\s*"([^"]*)"`, 'm'))?.[1] ?? '';
    const model = key('model');
    const known = readJson(path.join(home, '.codex', 'models_cache.json'))?.models?.find((m) => m.slug === (asked || model));
    return { model, effort: key('model_reasoning_effort') || (known?.default_reasoning_level ?? '') };
  },
  // The `domovoi` command writes its requests into runDir, so the sandbox gets that folder; its network stays closed.
  command({ bin, prompt, session, model, effort, mode, system, folder, runDir, toolsUrl, research, offline, untrusted }) {
    const args = [...(research ? ['--search'] : []), 'exec', '--json', '--skip-git-repo-check', '-C', folder, '--add-dir', runDir];
    if (toolsUrl && !untrusted) args.push('-c', `mcp_servers.game_tools.url=${JSON.stringify(toolsUrl)}`);
    if (offline || untrusted) args.push('-c', 'web_search="disabled"');
    args.push('-c', `developer_instructions=${JSON.stringify(system)}`);
    args.push(...{ approve: ['--approve-for-me'], workspace: ['-s', 'workspace-write'], full: ['--dangerously-bypass-approvals-and-sandbox'] }[untrusted ? 'workspace' : mode]);
    if (model) args.push('-m', model);
    if (effort) args.push('-c', `model_reasoning_effort=${JSON.stringify(effort)}`);
    if (session) args.push('resume', session);
    args.push('-');
    return { bin, args, stdin: prompt };
  },
  parser: () => {
    return (ev) => {
      if (ev.type === 'thread.started') return { sessionId: ev.thread_id };
      const item = ev.item;
      if (ev.type === 'item.started' && item?.type === 'command_execution') return { lines: [tool('shell', item.command)] };
      if (ev.type === 'item.started' && item?.type === 'mcp_tool_call') return { lines: [tool(`${item.server}.${item.tool}`, '')] };
      if (ev.type === 'item.completed' && item?.type === 'agent_message') return { lines: [`💭 ${clip(item.text)}`], answer: item.text };
      if (ev.type === 'item.completed' && item?.type === 'file_change') return { lines: [tool('edit', item.changes?.map((c) => c.path).join(', '))] };
      if (ev.type === 'turn.completed') {
        const u = ev.usage ?? {};
        const cached = u.cached_input_tokens ?? 0;
        return { total: { input: (u.input_tokens ?? 0) - cached, cached, output: u.output_tokens ?? 0 }, result: { ok: true } };
      }
      if (ev.type === 'turn.failed' || ev.type === 'error') {
        const message = ev.error?.message ?? ev.message;
        const limit = codexLimit(message);
        return { lines: [`⚠ ${clip(message)}`], result: { ok: false, ...(limit && { limit }) } };
      }
      return {};
    };
  },
};

const antigravity = {
  name: 'Antigravity',
  defaultBin: isWin ? path.join(process.env.LOCALAPPDATA ?? '', 'agy', 'bin', 'agy.exe') : onPath('agy'),
  efforts: [], // Gemini's reasoning level is part of the model name (gemini-4-neon-xhigh)
  modes: { auto: 'Auto', 'accept-edits': 'File edits only', skip: 'No checks' },
  connect: (url) => `agy mcp add domovoi ${url}`,
  newSession: () => null, // agy reports conversation_id
  defaults: () => ({ model: '', effort: '' }), // agy keeps no default model in a file
  models: (bin) =>
    new Promise((resolve) =>
      execFile(bin, ['models'], { timeout: 30000, windowsHide: true }, (err, out) => resolve(err ? [] : out.split('\n').map((l) => l.split('\t')[0].trim()).filter(Boolean))),
    ),
  // Its models come in groups with limits of their own, and which group the run used is not known: the first one to be back is
  // the answer. If it was another one, the next run is refused and asks again.
  resetsAt: (bin) =>
    new Promise((resolve) =>
      execFile(bin, ['usage', '--json'], { timeout: 30000, windowsHide: true }, (err, out) => {
        try {
          const back = JSON.parse(out).command.data.groups
            .map((g) => g.buckets.filter((b) => b.remaining_fraction < 0.005).map((b) => Date.parse(b.reset_time)))
            .filter((times) => times.length)
            .map((times) => Math.max(...times));
          resolve(back.length ? Math.min(...back) : null);
        } catch {
          resolve(null);
        }
      }),
    ),
  command(options) {
    const { bin, prompt, session, model, system, runDir, evaluating, untrusted } = options;
    const mode = untrusted ? 'accept-edits' : options.mode;
    // agy reads MCP servers from its own config. Only the asset tools of the existing Domovoi connection.
    const tools = [...Object.keys(require('./services').tools).filter((name) => name !== 'upload_tripo_image'),
      'tripo_multiview_to_model', 'tripo_texture_model', 'tripo_rig_model', 'tripo_text_to_motion', 'tripo_retarget_model',
      'tripo_smart_low_poly_model', 'tripo_generate_pbr', 'tripo_uv_unwrap', 'tripo_segment_model', 'tripo_texture_upscale',
      'tripo_complete_model', 'tripo_list_model_assets', 'tripo_list_motion_presets', 'tripo_list_motion_assets', 'tripo_get_motion_asset',
      'tripo_text_to_model', 'tripo_image_to_model', 'tripo_export_model', 'tripo_get_model_task',
      'tripo_get_model_task_progress', 'tripo_get_model_task_by_idempotency_key', 'tripo_get_model_asset', 'tripo_get_model_export',
      'meshy_text_to_3d_preview', 'meshy_text_to_3d_refine', 'meshy_image_to_3d', 'meshy_multi_image_to_3d', 'meshy_texture_model',
      'meshy_remesh_model', 'meshy_check_rigging', 'meshy_rig_model', 'meshy_animate_model', 'meshy_list_animations',
      'meshy_text_to_motion', 'meshy_text_to_image', 'meshy_image_to_image', 'meshy_image_to_relief', 'meshy_resize_model',
      'meshy_download_model', 'meshy_get_task', 'meshy_list_tasks', 'meshy_get_balance', 'meshy_get_account'];
    const settings = { permissions: { allow: ['command(domovoi)', ...(evaluating || untrusted || options.analysis ? [] : tools.map((name) => `mcp(domovoi/${name})`))] } };
    const args = ['--output-format', 'stream-json', '--mode', mode === 'skip' ? 'auto' : mode, '--settings', JSON.stringify(settings), '--add-dir', runDir];
    if (mode === 'skip') args.push('--dangerously-skip-permissions');
    if (model) args.push('--model', model);
    if (session) args.push('--conversation', session);
    return { bin, args, stdin: `${system}\n\n${prompt}` }; // not -p: Windows takes a command line of 32,767 characters at most
  },
  parser: () => {
    const text = new Map(); // step_index → streamed response text
    return (ev) => {
      if (ev.event === 'init') return { sessionId: ev.conversation_id };
      const s = ev.step_update;
      // The usage in its result is of the whole conversation, earlier runs in it included; that of a step is its own.
      const spent = s?.usage && { spent: { input: s.usage.input_tokens ?? 0, cached: s.usage.cache_read_tokens ?? 0, output: s.usage.output_tokens ?? 0 } };
      if (s?.step_type === 'agent_response') {
        if (s.text_delta) text.set(s.step_index, (text.get(s.step_index) ?? '') + s.text_delta);
        if (s.state === 'DONE' && text.get(s.step_index)) return { ...spent, lines: [`💭 ${clip(text.get(s.step_index))}`], answer: text.get(s.step_index) };
      }
      if (s?.step_type === 'tool' && s.state === 'ACTIVE' && s.tool_name) return { lines: [tool(s.tool_name, s.tool_info?.command ?? s.tool_info?.parameters?.CommandLine ?? s.tool_info?.path ?? '')] };
      if (ev.event === 'result') {
        const r = ev.result;
        // agy reports SUCCESS even when headless mode denied the tools it needed.
        const denied = (r.denied_actions ?? []).map((a) => a.action);
        const lines = [r.error, denied.length && `permission denied: ${denied.join(', ')}`].filter(Boolean).map((e) => `⚠ ${clip(e)}`);
        const limited = /(quota|usage) limit|quota reached|exhausted your quota/i.test(r.error ?? '');
        return { result: { ok: r.status === 'SUCCESS' && !denied.length, ...(limited && { limit: { until: null } }) }, lines };
      }
      return { ...spent };
    };
  },
};

module.exports = { claude, codex, antigravity };
