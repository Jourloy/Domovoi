// The language of the app, for the main process and for the window alike. The English text is the key of its translations in
// src/languages/, and is shown where there is none. `npm run texts` finds the calls of t() and brings the translations in line.
const LANGUAGES = {
  en: { name: 'English', locale: 'en-GB', forms: ['one', 'other'] },
  ru: { name: 'Русский', locale: 'ru', forms: ['one', 'few', 'many'] },
  es: { name: 'Español', locale: 'es', forms: ['one', 'other'] },
  'pt-BR': { name: 'Português (Brasil)', locale: 'pt-BR', forms: ['one', 'other'] },
  zh: { name: '简体中文', locale: 'zh-CN', forms: ['other'] },
  de: { name: 'Deutsch', locale: 'de', forms: ['one', 'other'] },
  fr: { name: 'Français', locale: 'fr', forms: ['one', 'other'] },
};

let spoken = 'en';
let translations = {};
function speak(language, texts = {}) {
  spoken = language;
  translations = texts;
}
const locale = () => LANGUAGES[spoken].locale;

// t('{n} run|{n} runs', { n }): the forms for a number go in one text, `|` between them. What follows ## in the English text
// tells apart equal texts of different meaning and is never shown.
function t(text, values = {}) {
  const found = translations[text];
  let shown = found || text.replace(/##.*$/, '');
  if (typeof values.n === 'number' && shown.includes('|')) {
    const { locale, forms } = LANGUAGES[found ? spoken : 'en'];
    const all = shown.split('|');
    shown = all[forms.indexOf(new Intl.PluralRules(locale).select(values.n))] ?? all.at(-1);
  }
  return shown.replace(/\{(\w+)\}/g, (whole, name) => (name in values ? String(values[name]) : whole));
}

if (typeof module !== 'undefined') module.exports = { LANGUAGES, speak, locale, t };
