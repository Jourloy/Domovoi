const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { LANGUAGES, speak, t } = require('../src/ui/language');
const { collect, translated, read } = require('../scripts/texts');

const texts = [...collect().keys()];
const kept = (text) => [...new Set(text.match(/\{\w+\}|<[^>]+>/g) ?? [])].sort();
const ends = (text) => [/^\s*/.exec(text)[0], /\s*$/.exec(text)[0]];

test('every language has a translation of every text, whole and with its forms for a number', () => {
  for (const code of translated) {
    const translations = read(code);
    assert.deepEqual(texts.filter((text) => !translations[text]), [], `${code}: translate these after npm run texts`);
    assert.deepEqual(Object.keys(translations).filter((text) => !texts.includes(text)), [], `${code}: npm run texts removes these`);
    for (const [text, translation] of Object.entries(translations)) {
      const forms = translation.split('|');
      assert.equal(forms.length, text.includes('|') ? LANGUAGES[code].forms.length : 1, `${code}: ${translation}`);
      for (const form of forms) assert.deepEqual(kept(form), kept(text), `${code}: ${translation}`);
      assert.deepEqual(ends(translation), ends(text), `${code}: ${translation}`);
    }
  }
});

test('no text of the window is left without data-t', () => {
  const page = fs.readFileSync(path.join(__dirname, '../src/ui/index.html'), 'utf8').replace(/<svg[\s\S]*?<\/svg>/g, '');
  const rest = page.slice(page.indexOf('<body>')).replace(/<(\w+)(?=[^>]*\sdata-t[\s>])[^>]*>[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ');
  assert.deepEqual([...new Set(rest.split(/\s+/).filter((word) => /\p{L}{2}/u.test(word)))], ['domovoi', 'Domovoi']);
});

test('the form follows the number, and English stands in for what is not translated', () => {
  speak('ru', { '{n} run|{n} runs': '{n} запуск|{n} запуска|{n} запусков' });
  assert.deepEqual([1, 2, 5, 21].map((n) => t('{n} run|{n} runs', { n })), ['1 запуск', '2 запуска', '5 запусков', '21 запуск']);
  assert.equal(t('{n} core|{n} cores', { n: 2 }), '2 cores');
  assert.equal(t('Open##a build'), 'Open');
  speak('en');
  assert.equal(t('{n} run|{n} runs', { n: 1 }), '1 run');
});
