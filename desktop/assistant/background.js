// Keeps the app running after the command that started it is over: under systemd or launchd of the user, which also start it with
// the computer, and where there is neither, as in many containers, as a process of its own.
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DIR } = require('./home');

const APP = path.join(DIR, 'current', 'domovoi-assistant');
const LOG = path.join(DIR, 'log.txt');
const NAME = 'domovoi-assistant';
const LABEL = 'com.jourloy.domovoi-assistant';
const UNIT = path.join(os.homedir(), '.config/systemd/user', `${NAME}.service`);
const PLIST = path.join(os.homedir(), 'Library/LaunchAgents', `${LABEL}.plist`);

const works = (program, ...args) => {
  try {
    execFileSync(program, args, { stdio: 'ignore', timeout: 20_000 });
    return true;
  } catch {
    return false;
  }
};
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const xml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const quoted = (text) => `"${text.replace(/[\\"]/g, '\\$&').replace(/%/g, '%%')}"`;

function systemd() {
  if (!works('systemctl', '--user', 'show-environment')) return false;
  write(UNIT, `[Unit]
Description=Domovoi for an AI assistant

[Service]
Environment=${quoted(`DOMOVOI_ASSISTANT_DIR=${DIR}`)} DOMOVOI_KEPT=1
ExecStart=${quoted(APP)} run
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
`);
  works('loginctl', 'enable-linger'); // so that it runs while nobody is signed in; not every system allows it
  return works('systemctl', '--user', 'daemon-reload') && works('systemctl', '--user', 'enable', '--now', NAME);
}

function launchd() {
  write(PLIST, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${LABEL}</string>
<key>ProgramArguments</key><array><string>${xml(APP)}</string><string>run</string></array>
<key>EnvironmentVariables</key><dict><key>DOMOVOI_ASSISTANT_DIR</key><string>${xml(DIR)}</string><key>DOMOVOI_KEPT</key><string>1</string></dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>StandardOutPath</key><string>${xml(LOG)}</string>
<key>StandardErrorPath</key><string>${xml(LOG)}</string>
</dict></plist>
`);
  works('launchctl', 'bootout', `gui/${process.getuid()}/${LABEL}`);
  return works('launchctl', 'bootstrap', `gui/${process.getuid()}`, PLIST);
}

function alone() {
  const log = fs.openSync(LOG, 'w');
  spawn(APP, ['run'], { detached: true, stdio: ['ignore', log, log], cwd: DIR, env: { ...process.env, DOMOVOI_ASSISTANT_DIR: DIR } }).unref();
  fs.closeSync(log);
}

function start() {
  if (process.platform === 'darwin' ? launchd() : systemd()) return;
  alone();
}

// Whoever keeps it running would start it again: it is told not to, now and after the next start of the computer.
function release() {
  if (fs.existsSync(UNIT)) {
    works('systemctl', '--user', 'disable', '--now', NAME);
    fs.rmSync(UNIT);
  }
  if (fs.existsSync(PLIST)) {
    works('launchctl', 'bootout', `gui/${process.getuid()}/${LABEL}`);
    fs.rmSync(PLIST);
  }
}

// The new version takes over: launchd and systemd start it themselves.
function restart() {
  if (!process.env.DOMOVOI_KEPT) alone();
}

module.exports = { start, release, restart };
