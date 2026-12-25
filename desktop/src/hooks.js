// The personal clients call the installed CLI before a shell command. Only rewrite the command, never
// execute it from a hook (hooks may have more permissions than the agent's shell).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('crypto');
const { workload } = require('./builds');
const { t } = require('./ui/language');

const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'";
const powershell = (s) => "& '" + s.replaceAll("'", "''") + "'";
const group = 'domovoi-heavy';

function definition(agent, bin, windows = process.platform === 'win32') {
  const file = (windows ? path.win32 : path.posix).join(bin, windows ? 'domovoi.cmd' : 'domovoi');
  const command = windows ? agent === 'claude' ? powershell(file) : `"${file}"` : quote(file);
  const handler = { type: 'command', command: `${command} hook ${agent}`, ...(windows && agent === 'claude' && { shell: 'powershell' }) };
  return { matcher: agent === 'antigravity' ? 'run_command' : agent === 'claude' ? '^(Bash|PowerShell)$' : '^Bash$', hooks: [handler] };
}

function configFile(agent) {
  const home = os.homedir();
  if (agent === 'codex') return path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'hooks.json');
  if (agent === 'claude') return path.join(process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'settings.json');
  if (agent === 'antigravity') return path.join(home, '.gemini', 'config', 'hooks.json');
  throw new Error('Unknown local agent.');
}

// Inspect on opening Settings. On an explicit connect/disconnect re-read the file and change only our
// own group. Refuse to overwrite malformed files, a changed group or a concurrent edit.
function configure(agent, bin, enabled, file = configFile(agent)) {
  if (fs.existsSync(file)) file = fs.realpathSync(file);
  const read = () => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
  const original = read();
  let config;
  try {
    config = JSON.parse((original ?? '{}').replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(t('Invalid JSON in {file}. Fix it before connecting.', { file }));
  }
  const object = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const key = agent === 'antigravity' ? group : 'hooks';
  const section = config?.[key] === undefined ? {} : config[key];
  const list = section?.PreToolUse === undefined ? [] : section.PreToolUse;
  if (!object(config) || !object(section) || !Array.isArray(list)) throw new Error(t('Check the hook format in {file}.', { file }));
  const entry = definition(agent, bin);
  const own = (e) => e?.matcher === entry.matcher && e.hooks?.length === 1 && e.hooks[0]?.command === entry.hooks[0].command;
  const installed = list.some(own);
  if (key === group && Object.hasOwn(config, key) && !installed) throw new Error(t('The group "{group}" is already in use in {file}.', { group, file }));
  if (enabled === undefined || installed === enabled) return { file, installed };
  if (enabled) section.PreToolUse = [...list, entry];
  else {
    section.PreToolUse = list.filter((e) => !own(e));
    if (!section.PreToolUse.length) delete section.PreToolUse;
  }
  if (Object.keys(section).length) config[key] = section;
  else delete config[key];
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(config, null, 2) + '\n', { flag: 'wx', mode: fs.statSync(file, { throwIfNoEntry: false })?.mode ?? 0o600 });
    if (read() !== original) throw new Error(t('The settings changed. Try again.'));
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  return { file, installed: enabled };
}

// Keep the original shell quoting, environment assignments and redirections. Split only at unquoted
// operators. Leave scripts, substitutions and here documents to an explicit domovoi heavy invocation.
function rewrite(command, prefix, ps) {
  if (/<<|\$\(|`/.test(command)) return command;
  const tokens = command.match(/"(?:\\.|[^"\\])*"|'[^']*'|\\.|&&|\|\||[;&|\r\n]|[^"'\\;&|\r\n]+/g);
  if (!tokens || tokens.join('') !== command) return command;
  let part = '';
  let result = '';
  const wrap = () => {
    const start = part.match(ps ? /^(\s*)(?:&\s+)?/ : /^(\s*(?:(?:env|time|command)\s+)?(?:\w+=(?:"[^"]*"|'[^']*'|[^\s'"]+)\s+)*)/);
    const rest = part.slice(start[0].length);
    const words = rest.match(/"[^"]*"|'[^']*'|\S+/g)?.map((word) => word.replace(/^(['"])(.*)\1$/, '$2'));
    const load = words && workload(words);
    if (!load) return part;
    return `${start[1]}${prefix}${load.exclusive ? ' --exclusive' : ''} -- ${rest}`;
  };
  for (const token of tokens) {
    if (/^[;&|\r\n]+$/.test(token) && !(ps && token === '&' && !part.trim())) {
      result += wrap() + token;
      part = '';
    } else part += token;
  }
  return result + wrap();
}

function intercept(agent, bin, event, windows = process.platform === 'win32') {
  const agy = agent === 'antigravity';
  const command = agy ? event.toolCall?.args?.CommandLine : event.tool_input?.command;
  if (typeof command !== 'string' || (agy ? event.toolCall?.name !== 'run_command' : !['Bash', 'PowerShell'].includes(event.tool_name))) return {};
  const ps = event.tool_name === 'PowerShell' || (windows && agent !== 'claude');
  const file = (windows ? path.win32 : path.posix).join(bin, windows && ps ? 'domovoi.cmd' : 'domovoi');
  const launcher = ps ? powershell(file) : quote(windows ? file.replaceAll('\\', '/') : file);
  const updated = rewrite(command, `${launcher} heavy --agent ${agent}`, ps);
  if (updated === command) return {};
  if (agy) return { overwrite: { CommandLine: updated } };
  // Codex requires allow with updatedInput. On Claude it would skip the ordinary permission prompt.
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', ...(agent === 'codex' && { permissionDecision: 'allow' }), updatedInput: { ...event.tool_input, command: updated } } };
}

module.exports = { configure, definition, intercept };
