// Which version the app may move to. With our site it is the latest one, by itself. With a server of the owner's own it is the
// version of that server, and only when the owner says so: neither changes behind the owner's back, and they always fit.
// electron-builder removes the build section of package.json from the installed app.
const RELEASES = 'https://github.com/Jourloy/Domovoi/releases';

const numbers = (version) => (/^\d+\.\d+\.\d+$/.test(version ?? '') ? version.split('.').map(Number) : null);

function newer(a, b) {
  const [x, y] = [numbers(a), numbers(b)];
  if (!x || !y) return false;
  const i = x.findIndex((n, at) => n !== y[at]);
  return i >= 0 && x[i] > y[i];
}

// Every release has the installers and the manifests of its version, see scripts/release.sh.
const feed = (version) => ({ provider: 'generic', url: `${RELEASES}/${version ? `download/v${version}` : 'latest/download'}` });

module.exports = { newer, feed };
