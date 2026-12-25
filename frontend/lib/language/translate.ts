import {languages, type Language} from "./list";

/** Translations by the English text, which is also what the site shows when there is none. */
export type Dictionary = Record<string, string>;
export type Values = Record<string, string | number | null | undefined | false>;

const plurals = new Map<Language, Intl.PluralRules>();
const numbers = new Map<Language, Intl.NumberFormat>();
function cached<T>(cache: Map<Language, T>, language: Language, make: () => T): T {
	if (!cache.has(language)) cache.set(language, make());
	return cache.get(language)!;
}

/** The categories a text with `n` has a form for, in the order of the forms. Millions in es, pt and fr take the last one. */
const categories: Record<Language, Intl.LDMLPluralRule[]> = {
	en: ["one", "other"],
	ru: ["one", "few", "many"],
	es: ["one", "other"],
	"pt-BR": ["one", "other"],
	zh: ["other"],
	de: ["one", "other"],
	fr: ["one", "other"],
};
export const pluralForms = (language: Language) => categories[language].length;

/**
 * The text in the language, before its values are put in. Forms for a number go in one text: "{n} issue|{n} issues".
 * What follows `##` only tells apart equal English texts of different meaning and is never shown.
 */
export function pattern(language: Language, dictionary: Dictionary | undefined, text: string, values?: Record<string, unknown>): string {
	const found = dictionary?.[text];
	const spoken = found ? language : "en";
	const shown = found || text.replace(/##[\s\S]*$/, "");
	if (typeof values?.n !== "number" || !shown.includes("|")) return shown;
	const rules = cached(plurals, spoken, () => new Intl.PluralRules(languages[spoken].locale));
	const forms = shown.split("|");
	const index = categories[spoken].indexOf(rules.select(values.n));
	return forms[index] ?? forms[forms.length - 1];
}

/** Numbers are written the way of the language, and `n` does not part from the word it counts. */
export function translate(language: Language, dictionary: Dictionary | undefined, text: string, values?: Values): string {
	return pattern(language, dictionary, text, values).replace(/\{(\w+)\}( ?)/g, (whole, name: string, space: string) => {
		if (!values || !(name in values)) return whole;
		const value = values[name];
		if (typeof value !== "number") return (value || "") + space;
		return cached(numbers, language, () => new Intl.NumberFormat(languages[language].locale)).format(value) + (name === "n" && space ? "\u00a0" : space);
	});
}
