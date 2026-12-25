// The texts of the app and their translations in src/languages/. The English text is the key.
//   npm run texts           adds new texts to every language with an empty translation and removes the ones no longer used
const fs = require('fs');
const path = require('path');
const { LANGUAGES } = require('../src/ui/language');

const SRC = path.join(__dirname, '..', 'src');
const DIR = path.join(SRC, 'languages');
const translated = Object.keys(LANGUAGES).filter((code) => code !== 'en');
const fileOf = (code) => path.join(DIR, `${code}.json`);
const read = (code) => (fs.existsSync(fileOf(code)) ? JSON.parse(fs.readFileSync(fileOf(code), 'utf8')) : {});

const STRING = `'((?:[^'\\\\\\n]|\\\\.)*)'|"((?:[^"\\\\\\n]|\\\\.)*)"`;
const unescape = (text) => text.replace(/\\(.)/g, '$1');

// Every text → the places it is used in.
function collect() {
  const texts = new Map();
  const find = (file, pattern) => {
    const code = fs.readFileSync(path.join(SRC, file), 'utf8');
    for (const m of code.matchAll(pattern)) {
      const text = m.groups?.text ?? unescape(m.slice(1).find((part) => part !== undefined));
      if (!/\p{L}/u.test(text)) continue;
      texts.set(text, [...(texts.get(text) ?? []), `${file}:${code.slice(0, m.index).split('\n').length}`]);
    }
  };
  // The markup of the window: elements with data-t whole, with the tags inside them, and what only a screen reader or an empty field shows.
  find('ui/index.html', /<(?<tag>\w+)(?=[^>]*\sdata-t[\s>])[^>]*>(?<text>[\s\S]*?)<\/\k<tag>>/g);
  find('ui/index.html', /\s(?:aria-label|placeholder)="([A-Z][^"]*)"/g);
  for (const file of fs.readdirSync(SRC, { recursive: true })) if (file.endsWith('.js')) find(file.split(path.sep).join('/'), new RegExp(`\\bt\\((?:${STRING})`, 'g'));
  // Shown by the window as they come: names of the modes of agents, and what went wrong with a test build on its way here.
  const modes = fs.readFileSync(path.join(SRC, 'agents.js'), 'utf8').match(/modes: \{.*\}/g).join('\n');
  for (const [, text] of modes.matchAll(/: '([^']+)'/g)) texts.set(text, ['agents.js']);
  for (const file of ['parcels.js', 'peers.js']) find(file, new RegExp(`new Error\\((?:${STRING})\\)`, 'g'));
  return texts;
}

module.exports = { collect, translated, read };

if (require.main === module) {
  const texts = [...collect().keys()].sort();
  for (const code of translated) {
    const old = read(code);
    fs.writeFileSync(fileOf(code), `${JSON.stringify(Object.fromEntries(texts.map((text) => [text, old[text] ?? ''])), null, 2)}\n`);
    console.log(`${code}: ${texts.filter((text) => !old[text]).length} to translate of ${texts.length}`);
  }
}
