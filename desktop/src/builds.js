// Shared by the command hook and the CLI. Only the CLI knows the working directory after a shell's cd.
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');

function workload([file, ...args]) {
  const name = file.split(/[\\/]/).pop().toLowerCase().replace(/\.(exe|cmd|bat|sh|ps1)$/, '');
  const has = (pattern) => args.some((arg) => pattern.test(arg));
  if (has(/^(-{1,2}version|--help|-h)$/i)) return;
  if (/^blender(?:-.*)?$/.test(name)) return { build: false };
  if (/^godot/.test(name)) {
    if (has(/^--export(-release|-debug|-pack|-patch)?$/)) return { build: true, exclusive: true };
    if (has(/^--(headless|import|editor)$/)) return { build: true };
    return;
  }
  if (name === 'unity' && !has(/^(-batchmode|build|run|test)$/i)) return;
  if (name === 'runuat' && has(/^(-package|buildcookrun)$/i)) return { build: true, exclusive: true };
  if (/^(unity|unrealeditor-cmd|unrealbuildtool|runuat|build|make|gmake|ninja|msbuild|xcodebuild|gradle|gradlew|mvn|mvnw|tsc)$/.test(name)) return { build: true };
  if (name === 'cmake' && has(/^--(build|install)$/)) return { build: true };
  if (name === 'cargo' && has(/^(build|b|test|t|check|clippy|bench|run|rustc|clean)$/)) return { build: true };
  if (/^(go|dotnet)$/.test(name) && has(/^(build|test|publish|run|clean)$/)) return { build: true };
  if (/^(npm|npx|yarn|pnpm|bun|bunx|next|vite|turbo|nx)$/.test(name) && has(/^(build|test|export|compile|typecheck|check-types)(:.*)?$/)) return { build: true };
  if (/^(pwsh|powershell|bash|sh)$/.test(name) && has(/(^|[\\/])(build|runuat)\.(ps1|bat|sh)$/i)) return { build: true };
}

// A linked checkout has a .git file. Do not follow it to the main repository. Without Git, use the nearest
// project directory, falling back to the working directory. Only the digest leaves the process.
function buildKey(cwd, args = []) {
  const at = args.findIndex((s) => s === '-C' || /^(--manifest-path|--prefix|--cwd|--project|-projectpath|--path|--build)(=|$)/i.test(s));
  const target = (at >= 0 && (args[at].includes('=') ? args[at].slice(args[at].indexOf('=') + 1) : args[at + 1]))
    || args.find((s) => /\.uproject$/i.test(s))?.replace(/^-project=/i, '');
  let start = fs.realpathSync.native(cwd);
  if (target && !target.startsWith('-')) {
    const file = path.resolve(cwd, target);
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    if (stat) start = fs.realpathSync.native(stat.isDirectory() ? file : path.dirname(file));
  }
  let root;
  for (let dir = start; ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.git'))) {
      root = dir;
      break;
    }
    if (!root && ['package.json', 'Cargo.toml', 'go.mod', 'project.godot', 'CMakeLists.txt'].some((f) => fs.existsSync(path.join(dir, f)))) root = dir;
    if (dir === path.dirname(dir)) break;
  }
  root ??= start;
  return createHash('sha256').update(process.platform === 'win32' ? root.toLowerCase() : root).digest('hex');
}

module.exports = { workload, buildKey };
