// Free pictures for articles: Wikimedia Commons, and Openverse where it has too few. The app itself asks whose a picture is and
// on what terms, so an agent cannot get that wrong. Only licences that let a blog show a picture, also when it earns money.
const pages = require('./pages');

const COMMONS = 'https://commons.wikimedia.org/w/api.php';
const OPENVERSE = 'https://api.openverse.org/v1/images/';
const SHOWN = 8;
const ENOUGH = 4;
const LEAST_WIDTH = 1000;
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

const line = (text) => pages.plain(String(text ?? '')).slice(0, 300);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ask(address, params) {
  // Without `format` Openverse shows its answer as a page for people.
  const { status, body } = await pages.open(`${address}?${new URLSearchParams({ format: 'json', ...params })}`);
  if (status !== 200) throw new Error(`${new URL(address).hostname} answered ${status}`);
  return JSON.parse(body);
}

async function commons(params, width) {
  for (let left = 3; ; left--) {
    const answer = await ask(module.exports.hosts.commons, {
      action: 'query', formatversion: 2, ...params,
      prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: width, iiextmetadatafilter: 'License|LicenseShortName|LicenseUrl|Artist|Restrictions',
    });
    // Its search turns down whoever asks a few times in a minute.
    if (!answer.error) return (answer.query?.pages ?? []).sort((a, b) => a.index - b.index).map(ofCommons).filter(Boolean);
    if (left === 1) throw new Error(`Wikimedia Commons answered "${answer.error.code}"`);
    await pause(module.exports.hosts.wait);
  }
}

function ofCommons({ pageid, title, imageinfo: [i] = [] }) {
  if (!i) return null;
  const { License, LicenseShortName, LicenseUrl, Artist, Restrictions } = Object.fromEntries(Object.entries(i.extmetadata ?? {}).map(([k, v]) => [k, v.value]));
  const own = /^(pd|cc0|cc-zero)/i.test(License ?? '');
  // Some words are there only for programs: "Unknown author" after the same in the reader's language.
  const author = line(String(Artist ?? '').replace(/<(\w+)[^>]*display:\s*none[^>]*>[^<]*<\/\1>/gi, '')) || (own ? 'Unknown author' : '');
  // Restrictions: a person's right to their face, a trademark.
  if (!(own || /^cc-by(-sa)?-\d/i.test(License ?? '')) || !author || Restrictions || !TYPES[i.mime] || i.width < LEAST_WIDTH) return null;
  return {
    id: `commons:${pageid}`, title: line(title.replace(/^File:|\.\w+$/g, '').replace(/_/g, ' ')), author,
    license: line(LicenseShortName), licenseUrl: safe(LicenseUrl), url: safe(i.descriptionurl), width: i.width, height: i.height, file: i.thumburl ?? i.url,
  };
}

function ofOpenverse(p) {
  const name = { by: 'CC BY', 'by-sa': 'CC BY-SA', cc0: 'CC0', pdm: 'Public domain' }[p.license];
  const author = line(p.creator) || (['cc0', 'pdm'].includes(p.license) ? 'Unknown author' : '');
  const url = safe(p.foreign_landing_url);
  if (!name || !author || !url || p.mature || (p.width && p.width < LEAST_WIDTH)) return null;
  return {
    id: `openverse:${p.id}`, title: line(p.title) || 'Untitled', author,
    license: p.license === 'pdm' ? name : `${name} ${p.license_version ?? ''}`.trim(), licenseUrl: safe(p.license_url), url,
    width: p.width, height: p.height, file: p.url, preview: p.thumbnail,
  };
}

// Old records have http: the same pages open by https.
const safe = (url) => String(url ?? '').replace(/^http:/, 'https:').match(/^https:\/\/[^\s<>]+$/)?.[0] ?? '';

async function image(address) {
  const { status, type, body } = await pages.open(address);
  const kind = TYPES[type.split(';')[0].trim()];
  if (status !== 200 || !kind) throw new Error(`The picture would not download: the site answered ${status} (${type}).`);
  return { body, kind };
}

// Pictures for these words, the fittest first, each with a small copy to look at.
async function find(words) {
  const failed = [];
  const from = (search) => search.catch((e) => {
    failed.push(e.message);
    return [];
  });
  const found = await from(commons({ generator: 'search', gsrnamespace: 6, gsrsearch: `${words} filetype:bitmap`, gsrlimit: 20 }, 500));
  // Without a key Openverse answers only a few searches a day.
  if (found.length < ENOUGH) found.push(...(await from(ask(module.exports.hosts.openverse, { q: words, license_type: 'commercial,modification', page_size: 20 }))).results?.map(ofOpenverse).filter(Boolean) ?? []);
  const pictures = (await Promise.all(found.slice(0, SHOWN).map(async (p) => {
    const small = await image(p.preview ?? p.file).catch(() => null);
    return small && { ...p, small };
  }))).filter(Boolean);
  if (!pictures.length && failed.length) throw new Error(`Free pictures could not be searched now: ${failed.join('; ')}. Try again in a minute.`);
  return pictures;
}

// The picture itself by the id from `find`, large enough for a page.
async function take(id) {
  const [, site, of] = id.match(/^(commons|openverse):([\w-]+)$/) ?? [];
  if (!site) throw new Error(`"${id}" is not an id from \`domovoi pictures-find\`.`);
  const picture = site === 'commons' ? (await commons({ pageids: of }, 1920))[0] : ofOpenverse(await ask(`${module.exports.hosts.openverse}${of}/`, {}));
  if (!picture?.url) throw new Error('This picture is not there any more or may not be used: take another one.');
  return { ...picture, ...await image(picture.file) };
}

module.exports = { find, take, hosts: { commons: COMMONS, openverse: OPENVERSE, wait: 3000 } };
