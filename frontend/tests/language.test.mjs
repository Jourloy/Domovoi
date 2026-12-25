import assert from "node:assert/strict";
import {test} from "node:test";
import {collect, readLocale, translated} from "../scripts/texts.mjs";
import {languageCodes, preferredLanguage, withLanguage, withoutLanguage} from "../lib/language/list.ts";
import {pluralForms, translate} from "../lib/language/translate.ts";
import {safeNext} from "../lib/routes.ts";

const texts = [...collect().keys()];
// What has to come through a translation whole; an ordinal ending is only English.
const kept = text => [...new Set(text.match(/\{\w+\}|<\/?\w+>/g) ?? [])].filter(part => part !== "{ending}").sort();
const ends = text => [/^\s*/.exec(text)[0], /\s*$/.exec(text)[0]];
const isTable = text => text.startsWith("|");

test("every language of the site has a translation of every text and nothing else", () => {
	assert.deepEqual([...translated, "en"].sort(), [...languageCodes].sort());
	for (const language of translated) {
		const locale = readLocale(language);
		assert.deepEqual(texts.filter(text => !locale[text]), [], `${language}: translate these after npm run texts`);
		assert.deepEqual(Object.keys(locale).filter(text => !texts.includes(text)), [], `${language}: npm run texts removes these`);
	}
});

test("translations keep the values, the elements, the spaces at the ends and the forms for a number", () => {
	const wrong = [];
	for (const language of translated)
		for (const [text, translation] of Object.entries(readLocale(language))) {
			const plain = text.replace(/##[\s\S]*$/, "");
			const forms = plain.includes("|") && !isTable(plain) ? translation.split("|") : [translation];
			const expected = forms.length > 1 || (plain.includes("|") && !isTable(plain)) ? pluralForms(language) : 1;
			if (forms.length !== expected) wrong.push(`${language}: ${forms.length} forms, not ${expected}: ${translation}`);
			const same = forms.every(form => String(kept(form)) === String(kept(plain))) && String(ends(translation)) === String(ends(plain));
			if (!same || translation.includes("##")) wrong.push(`${language}: ${text} → ${translation}`);
		}
	assert.deepEqual(wrong, []);
});

test("the form follows the number the way of the language", () => {
	const text = "{n} issue|{n} issues";
	const dictionary = {[text]: "{n} задача|{n} задачи|{n} задач"};
	const say = n => translate("ru", dictionary, text, {n}).replace(/\s/g, " ");
	assert.deepEqual([1, 3, 5, 11, 21, 1234].map(say), ["1 задача", "3 задачи", "5 задач", "11 задач", "21 задача", "1 234 задачи"]);
	assert.equal(translate("ru", undefined, text, {n: 2}), "2\u00a0issues");
	assert.equal(translate("fr", {[text]: "{n} tâche|{n} tâches"}, text, {n: 0}), "0\u00a0tâche");
	assert.equal(translate("en", undefined, "Free##of charge"), "Free");
});

test("an address gets the language once, and only an address of the site", () => {
	assert.equal(withLanguage("/", "de"), "/de");
	assert.equal(withLanguage("/#faq", "pt-BR"), "/pt-BR#faq");
	assert.equal(withLanguage("/w/acme?tab=1", "zh"), "/zh/w/acme?tab=1");
	assert.equal(withLanguage("/ru/login", "fr"), "/ru/login");
	assert.equal(withLanguage("https://example.com/a", "fr"), "https://example.com/a");
	assert.equal(withoutLanguage("/pt-BR"), "/");
	assert.equal(withoutLanguage("/ru/w/acme"), "/w/acme");
	assert.equal(withoutLanguage("/rules"), "/rules");
	assert.equal(safeNext("/ru/w/acme"), "/w/acme");
});

test("a visitor without a language gets the one read last, then the browser's", () => {
	assert.equal(preferredLanguage("fr", "de"), "fr");
	assert.equal(preferredLanguage("xx", "de-AT,en;q=0.8"), "de");
	assert.equal(preferredLanguage(undefined, "uk;q=0.9, pt-PT;q=0.8, en;q=0.1"), "pt-BR");
	assert.equal(preferredLanguage(undefined, "zh-CN"), "zh");
	assert.equal(preferredLanguage(undefined, "ja, de;q=0"), "en");
	assert.equal(preferredLanguage(undefined, null), "en");
});
