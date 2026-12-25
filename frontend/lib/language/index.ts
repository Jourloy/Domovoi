import {createElement, Fragment, type ReactNode} from "react";
import {currentLanguage, dictionaryOf} from "#language";
import {languages, type Language} from "./list";
import {pattern, translate, type Values} from "./translate";

export {currentLanguage as language};

/**
 * The text in the language of the page: `t("Delete {n} issue?|Delete {n} issues?", {n})`. The English text is written right
 * here as a string, for `npm run texts` to find it. Call it while drawing or in a handler, not when a module loads: then the
 * language is not known yet (a list of names has getters instead).
 */
export function t(text: string, values?: Values): string {
	const language = currentLanguage();
	return translate(language, dictionaryOf(language), text, values);
}

/** A text with elements in it: `rich("See the <a>guide</a>.", {a: text => <Link href="…">{text}</Link>})`. */
export function rich(text: string, values: Record<string, ReactNode | ((text: ReactNode) => ReactNode)>): ReactNode {
	const language = currentLanguage();
	const plain: Values = {};
	for (const [name, value] of Object.entries(values)) if (typeof value === "string" || typeof value === "number") plain[name] = value;
	const draw = (part: string): ReactNode => {
		const pieces: ReactNode[] = [];
		let last = 0;
		for (const match of part.matchAll(/<(\w+)>([\s\S]*?)<\/\1>|\{(\w+)\}/g)) {
			const [whole, tag, inside, name] = match;
			const value = values[tag ?? name];
			if (value === undefined || (name && name in plain)) continue;
			pieces.push(part.slice(last, match.index), typeof value === "function" ? value(draw(inside ?? "")) : value);
			last = match.index + whole.length;
		}
		pieces.push(part.slice(last));
		// The names are put in last, so nothing a person has typed is taken for an element.
		const shown = pieces.map(piece => (typeof piece === "string" ? translate(language, undefined, piece, plain) : piece));
		return shown.length === 1 ? shown[0] : createElement(Fragment, null, ...shown);
	};
	return draw(pattern(language, dictionaryOf(language), text, plain));
}

/** A formatter of dates, numbers or lists, made once for each language: `const day = perLanguage(l => new Intl.DateTimeFormat(l))`. */
export function perLanguage<T>(make: (locale: string) => T): () => T {
	const made = new Map<Language, T>();
	return () => {
		const language = currentLanguage();
		if (!made.has(language)) made.set(language, make(languages[language].locale));
		return made.get(language)!;
	};
}

/** For dates and numbers written with toLocaleString and the like. */
export const locale = () => languages[currentLanguage()].locale;

/** A name in the middle of a sentence: German writes its nouns with a capital there too. */
export const inside = (name: string) => (currentLanguage() === "de" ? name : name.toLowerCase());
