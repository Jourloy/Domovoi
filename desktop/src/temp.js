// Disposable folders for the runs that must see neither the home directory nor a repository: research and orders of outside services.
// They are named after the app's process, so the next start finds those this one could not remove, or left in a crash,
// and leaves the folders of an app that still runs alone.
const fs = require('fs');
const os = require('os');
const path = require('path');

const create = () => fs.mkdtempSync(path.join(os.tmpdir(), `domovoi-run-${process.pid}-`));

// Never throws: Windows refuses while a process left by an agent still holds the folder, and the run has to end anyway.
async function remove(dir) {
  try {
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (e) {
    console.error('Could not remove a temporary folder:', e);
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code !== 'ESRCH'; // another user's process may not be asked
  }
}

async function sweep() {
  const names = await fs.promises.readdir(os.tmpdir()).catch(() => []);
  const left = names.filter((name) => {
    const pid = name.match(/^domovoi-run-(\d+)-/)?.[1];
    return pid && !alive(Number(pid));
  });
  await Promise.all(left.map((name) => remove(path.join(os.tmpdir(), name))));
}

module.exports = { create, remove, sweep, alive };
