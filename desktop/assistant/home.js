// The folder of the app on the assistant's computer (install.sh makes it): versions/, the link `current` to the one in use, the
// settings with the key, and files of the site. DOMOVOI_ASSISTANT_DIR moves it.
const fs = require('fs');
const os = require('os');
const path = require('path');

const DIR = path.resolve(process.env.DOMOVOI_ASSISTANT_DIR || path.join(os.homedir(), '.domovoi-assistant'));
const FILE = path.join(DIR, 'settings.json');

// site: the Domovoi server; key, name, workspace: once connected; updates: whether the app updates by itself.
function load() {
  try {
    return { updates: true, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return { updates: true };
  }
}

// The key is for this user only. The file is replaced whole, so an interrupted write does not lose it.
function save(changed) {
  const next = { ...load(), ...changed };
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(`${FILE}.new`, JSON.stringify(next, null, 2), { mode: 0o600 });
  fs.renameSync(`${FILE}.new`, FILE);
  return next;
}

module.exports = { DIR, load, save };
